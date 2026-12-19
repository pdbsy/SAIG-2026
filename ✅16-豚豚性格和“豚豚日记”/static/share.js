// The canvas is both the preview and the exact PNG source. All text comes
// from the displayed version, including the revision and privacy selection.
export function shareText(text, hideNames) {
  if (!hideNames) return text;
  return text.replaceAll("米粒的", "我的").replaceAll("米粒", "我").replaceAll("青豆", "小伙伴");
}

// Only the personal diary needs the agreed meeting time and place.
// Keep the same speaker, outcome, tone and edit choice on the public card.
const privateMeeting = {
  bright: {
    borrow: ["我问小伙伴，能借把伞吗？", "我想借一把伞，还提了个见面时间！"],
    reschedule: ["小伙伴愿意借！问我能不能晚点见？", "小伙伴说能借！同个地方，晚点见行吗？"],
    confirm: ["好呀！我答应了，就晚点见！", "我说好！新时间说定啦！"]
  },
  gentle: {
    borrow: ["我问小伙伴，能不能借把伞。", "我想借一把伞，便提了个碰面的时间。"],
    reschedule: ["小伙伴愿意借，问能不能在原处晚些见。", "小伙伴说可以借伞，想把见面时间往后挪一挪。"],
    confirm: ["我答应了，就约好晚些再见。", "我说好，在原来的地方晚些见吧。"]
  },
  precise: {
    borrow: ["我申请借一把伞，提出见面的时间和地点。", "第一轮，我提出借伞请求和碰面安排。"],
    reschedule: ["小伙伴同意借伞，提议推迟见面，地点不变。", "第二轮，小伙伴同意借伞，建议稍晚见面。"],
    confirm: ["我接受调整，确认新的见面时间。", "第三轮，我确认按新时间见面。"]
  }
};

function font(size, weight = 500, serif = false) {
  const face = serif ? '"Kaiti SC",STKaiti,KaiTi,"Songti SC",serif' : '"PingFang SC","Microsoft YaHei",sans-serif';
  return weight + " " + size + "px " + face;
}

function lines(ctx, text, width) {
  // Keep a clock time, a point value and closing punctuation together.
  const words = text.match(/(?:\d{2}:\d{2}|\d+ *分|.)[，。？！、：；”]*/gu) || [];
  const output = [];
  let row = "";
  for (const word of words) {
    if (row && ctx.measureText(row + word).width > width) {
      output.push(row);
      row = word.trimStart();
    } else row += word;
  }
  if (row) output.push(row);
  if (output.length > 1 && output.at(-1).length <= 3) {
    const prev = output.at(-2);
    const split = Math.max(prev.lastIndexOf("，"), prev.lastIndexOf("。"), prev.lastIndexOf("！")) + 1;
    if (split > 4 && ctx.measureText(prev.slice(split) + output.at(-1)).width <= width) {
      output[output.length - 2] = prev.slice(0, split);
      output[output.length - 1] = prev.slice(split) + output.at(-1);
    }
  }
  return output;
}

function rect(ctx, x, y, w, h, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

export function drawCard(canvas, art, diary, persona, entryText, hidden, origin) {
  const ctx = canvas.getContext("2d");
  const meeting = hidden && diary.recordId === "umbrella";
  const body = entryText.map((text, i) => {
    const key = diary.entries[i].key;
    if (meeting && key !== "intro") return privateMeeting[diary.persona][key][diary.selected[i]];
    return shareText(text, hidden);
  });
  const result = meeting ? "已约好新的见面时间，尚未取伞。" : shareText(diary.result, hidden);
  const signed = (hidden ? "我的日记" : "米粒的日记") + "  ·  " + persona;
  ctx.font = font(16, 500, true);
  const groups = body.map(text => lines(ctx, text, 291));
  ctx.font = font(12);
  const conclusion = lines(ctx, result, 275);
  const bodyHeight = groups.reduce((sum, group) => sum + group.length * 26 + 6, 0);
  const panelHeight = 38 + conclusion.length * 19;
  const height = 165 + bodyHeight + panelHeight + 67;
  canvas.width = 1080;
  canvas.height = height * 3;
  ctx.scale(3, 3);
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e4edd7";
  ctx.fillRect(0, 0, 360, height);
  for (let y = 3; y < height; y += 9) {
    for (let x = 3; x < 360; x += 9) {
      ctx.fillStyle = "#bfcea9";
      ctx.fillRect(x, y, 1, 1);
    }
  }
  rect(ctx, 11, 13, 338, height - 21, 13, "#c9d2b5");
  rect(ctx, 10, 10, 340, height - 21, 13, "#fffdf6");
  ctx.save();
  ctx.clip();
  ctx.drawImage(art, 10, 10, 340, 100);
  ctx.restore();
  ctx.fillStyle = "#606e51";
  ctx.font = font(11, 600);
  ctx.fillText(hidden ? "校园互助    ·    随手记" : "12 月 18 日    星期五", 28, 32);
  ctx.fillStyle = "#293d30";
  ctx.font = font(20, 800, true);
  ctx.fillText(diary.subject, 28, 57);
  const colors = diary.recordId === "pending" ? ["#fff1cb", "#805222"] :
    diary.recordId === "declined" ? ["#f8e3d9", "#893d26"] : ["#e4efd8", "#386144"];
  rect(ctx, 28, 73, 52, 18, 6, colors[0]);
  ctx.fillStyle = colors[1];
  ctx.font = font(11, 700);
  ctx.fillText(diary.status, 37, 82);
  ctx.font = font(13, 650);
  ctx.fillStyle = "#815531";
  ctx.fillText(signed, 32, 129);
  ctx.font = font(16, 500, true);
  let y = 158;
  for (const group of groups) {
    for (const row of group) {
      ctx.fillStyle = "#3d392d";
      ctx.fillText(row, 32, y);
      ctx.fillStyle = "#e4e2d6";
      ctx.fillRect(31, y + 14, 298, .7);
      y += 26;
    }
    y += 6;
  }
  rect(ctx, 26, y, 308, panelHeight, 9, colors[0]);
  ctx.fillStyle = colors[1];
  ctx.font = font(12, 700);
  ctx.fillText("协商结果", 40, y + 16);
  ctx.font = font(12);
  conclusion.forEach((line, i) => ctx.fillText(line, 40, y + 36 + 19 * i));
  y += panelHeight;
  ctx.fillStyle = "#666c56";
  ctx.font = font(10, 600);
  ctx.fillText("豚豚日记  ·  虚构记录", 29, y + 28);
  ctx.textAlign = "right";
  ctx.fillText(origin, 331, y + 28);
  canvas.setAttribute("aria-label", [diary.subject, signed, ...body, diary.status, result, origin, "虚构记录"].join(" "));
  const name = "豚豚日记-" + diary.persona + "-" + diary.recordId + ".png";
  return encodePNG(canvas).then(png => new File([png], name, {type: "image/png"}));
}

// Chrome can defer the asynchronous encoder after several downloads.
// Reuse the preview pixels if the callback doesn't arrive. The caller
// discards any result superseded by a newer record, edit or privacy change.
function encodePNG(canvas) {
  return new Promise((resolve, reject) => {
    const fallback = () => {
      try {
        const data = canvas.toDataURL("image/png").split(",")[1];
        if (!data) throw new Error("图片生成失败，请重新预览。");
        const raw = atob(data);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        resolve(bytes);
      } catch (error) {
        reject(error);
      }
    };
    const timer = setTimeout(fallback, 1200);
    canvas.toBlob(blob => {
      clearTimeout(timer);
      if (blob) resolve(blob);
      else fallback();
    }, "image/png");
  });
}

export function canShare(file) {
  try {
    return !!navigator.share && !!navigator.canShare?.({files: [file]});
  } catch {
    return false;
  }
}

export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
