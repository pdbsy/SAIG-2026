"""Small QR encoder for local preview URLs. Versions 3-L to 5-L, byte mode, mask 0."""
import struct
import zlib


def multiply(a, b):
    result = 0
    while b:
        if b & 1:
            result ^= a
        b >>= 1
        a <<= 1
        if a & 256:
            a ^= 0x11D
    return result


def ecc(data, length=15):
    generator = [1]
    root = 1
    for _ in range(length):
        nxt = generator + [0]
        for i, value in enumerate(generator):
            nxt[i + 1] ^= multiply(value, root)
        generator = nxt
        root = multiply(root, 2)
    remainder = data[:] + [0] * length
    for i in range(len(data)):
        scale = remainder[i]
        for j, value in enumerate(generator):
            remainder[i + j] ^= multiply(scale, value)
    return remainder[-length:]


def matrix(url):
    raw = url.encode("ascii")
    # Each of these L-level versions has a single block and seven remainder bits.
    for n, capacity, parity in ((29,55,15),(33,80,20),(37,108,26)):
        if len(raw)+2 <= capacity:
            break
    else:
        raise ValueError("预览链接过长。")
    payload = f"0100{len(raw):08b}" + "".join(f"{c:08b}" for c in raw) + "0000"
    data = [int(payload[i:i+8], 2) for i in range(0, len(payload), 8)]
    data.extend(([236, 17] * 54)[:capacity - len(data)])
    stream = iter("".join(f"{c:08b}" for c in data + ecc(data, parity)) + "0000000")
    cells = [[None] * n for _ in range(n)]

    def target(x, y, radius, white):
        for row in range(max(0, y-radius), min(n, y+radius+1)):
            for col in range(max(0, x-radius), min(n, x+radius+1)):
                cells[row][col] = max(abs(col-x), abs(row-y)) not in white

    for i in range(n):
        cells[i][6] = cells[6][i] = i % 2 == 0
    for x, y in [(3, 3), (n-4, 3), (3, n-4)]:
        target(x, y, 4, {2, 4})
    target(n-7, n-7, 2, {1})
    # BCH format for level L and mask 000, including XOR mask.
    fmt = 0x77C4
    for i in range(15):
        bit = bool((fmt >> i) & 1)
        if i < 8:
            cells[i + (i >= 6)][8] = bit
            cells[8][n-1-i] = bit
        else:
            cells[8][14-i + (i == 8)] = bit
            cells[n-15+i][8] = bit
    cells[n-8][8] = True
    for pair, edge in enumerate(range(n-1, 0, -2)):
        if edge <= 6:
            edge -= 1
        for row in (range(n) if pair % 2 else reversed(range(n))):
            for col in (edge, edge-1):
                if cells[row][col] is None:
                    cells[row][col] = (next(stream) == "1") ^ ((row + col) % 2 == 0)
    assert next(stream, None) is None
    return cells


def png(url):
    def chunk(kind, raw):
        return struct.pack(">I", len(raw)) + kind + raw + struct.pack(">I", zlib.crc32(kind+raw))
    scale = 10
    cells = matrix(url)
    n = (len(cells)+8) * scale
    pad = b"\xff" * (4*scale)
    margin = (b"\0" + b"\xff" * n) * (4*scale)
    pixels = margin
    for row in cells:
        pixels += (b"\0" + pad + b"".join((b"\0" if c else b"\xff") * scale for c in row) + pad) * scale
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 0, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(pixels + margin, 9)) + chunk(b"IEND", b""))
