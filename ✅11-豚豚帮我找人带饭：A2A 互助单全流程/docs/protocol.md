# 校园带饭 A2A 消息与主人命令

本地模拟服务使用 JSON-RPC 2.0 的 `message/send` 消息结构，按 A2A 0.3 的 Message 与 DataPart 编排。只实现单条消息和回执重读，不提供流式任务、跨校身份互信或通用 A2A 服务。默认地址为 `http://127.0.0.1:8711`。能力描述见 [Agent Card](http://127.0.0.1:8711/.well-known/agent-card.json)。

## 一次完整的联系

1. 当前账号从同源 `GET /api/demo/01` 取得自己的模拟凭证 `actor`、`order.task`、`order.rev`。浏览器保留会话 Cookie。主人命令使用 `POST /api/demo/01`、`Content-Type: application/json` 和 `X-Demo-Owner`。必须同源，不能在命令中指定 `from`。
2. 主人先 `parse` 生成可编辑任务卡。`audience` 只返回人数和最早时间，不发消息。两个复选框由本人逐单选择，发送 `match` 时服务端按最终卡片重新核对金额、位置、限额和权限。
3. 通过后版本加一，冻结跑腿费。调度器在本机计算顺序，最多向本轮前三个合资格的豚豚逐一发送 `invite`。收件豚豚独立复核条件，生成一条 `eligible` 或 `reject`。此时还没有见面许可。
4. 允许自主接单且条件满足时，`auto` 表示由豚豚代答意愿。其余合格邀请用 `ask_owner` 询问本人，主人通过 `reply` 同意或拒绝。第一位同意即停止后续发送，其他待答复失效。全部拒绝或本轮超时，调度器重排未联系过的人选。
5. 接单方发 `propose`，委托方发 `terms_checked`，关联提议并核对价格、交接点和时刻。双方主人分别 `confirm` 才能取餐。任何一方均不能替另一方确认。
6. `pickup → deliver → receive → transfer → rate × 2`。争议时 `dispute` 暂停，模拟复核员 `resolve` 后按裁定放款或退回。改版、撤单、无人承接或取餐前撤回许可会解除相应担保。

未能继续交接时，`unmatched` 的 `data.cause` 区分无人可接 `unmatched`、整单超时 `expired`、接单人退出 `withdrawn` 和授权撤回 `revoked`。账本仍只依据随后产生的 `refund` 解冻一次。争议结案使用 `resolve.data.decision`，值为“放款”或“退款”。只有委托人亲自确认收货才产生 `receive`。

## 线上信封

下例展示一份已发出的邀请。`task` 是会话中的订单号，`rev` 是非负整数版本。`at` 是实际操作时刻，`time` 为模拟校园时间。`id` 唯一标识事件，和 `messageId` 相同。`contextId` 等于 `task`。虚拟账号 A–T 对应 /01–/20。

```json
{
  "jsonrpc": "2.0",
  "id": "i1",
  "method": "message/send",
  "params": {
    "message": {
      "kind": "message",
      "role": "user",
      "messageId": "i1",
      "contextId": "T11-12345678",
      "parts": [{
        "kind": "data",
        "data": {
          "v": 1, "id": "i1", "task": "T11-12345678", "rev": 1,
          "from": "agent:A", "to": "agent:I", "type": "invite",
          "at": "2026-12-18T03:30:00.000Z",
          "data": {
            "requirements": {
              "item": "一份番茄饭", "pickup": "一食堂", "place": "3栋南门",
              "deadline": "12:00", "meal": 12, "fee": 3
            },
            "time": "11:30"
          }
        }
      }]
    }
  }
}
```

公开回执只含账号与预计到达时间。`replyTo` 指回原事件。私有课表、详细路线、偏好和信用不进入回执。

```json
{
  "jsonrpc": "2.0",
  "id": "i1",
  "result": {
    "kind": "message", "role": "agent", "messageId": "e1", "contextId": "T11-12345678",
    "parts": [{
      "kind": "data",
      "data": {
        "v": 1, "id": "e1", "task": "T11-12345678", "rev": 1,
        "from": "agent:I", "to": "agent:A", "type": "eligible",
        "at": "2026-12-18T03:30:00.001Z",
        "data": {"replyTo": "i1", "match": {"id": "I", "eta": "11:43"}}
      }
    }]
  }
}
```

拒绝回执使用相同外层，事件类型改成 `reject`，`data` 可为 `{"replyTo":"i1","source":"agent","code":"unavailable","reason":"本次邀请已撤回"}`。主人拒绝和超时作为后续事件，不改写首次回执。

## 在本机接入

同源客户端可复用 [public/a2a.js](../public/a2a.js)。发单后在“通过回执”可查看原始请求与首次回执。HTTP 入口只接受本人当前版本已发送的原始邀请，不能绕过授权预检、扩大范围、接单或扣款。例子在未有人接单的 /01 运行，替换账号时保持发单人身份。

```js
import { inviteRequest } from '/a2a.js'
const base = '/api/demo/01'
const {actor, order} = await (await fetch(base)).json()
const event = order.events.find(e => e.rev === order.rev && e.type === 'invite')
if (!event) throw Error('请先授权并发出一轮邀请')
const request = inviteRequest(event)
const reply = await (await fetch('/api/demo/a2a', {
  method: 'POST',
  headers: {'Content-Type': 'application/json', 'X-Demo-Owner': actor},
  body: JSON.stringify(request)
})).json()
if (reply.error || reply.id !== request.id ||
    reply.result.parts[0].data.data.replyTo !== event.id) throw Error('回执不匹配')
```

`-32700` 表示 JSON 无法解析，`-32600` 为信封错误，`-32601` 为方法不可用，`-32602` 为身份、任务、版本或内容不匹配，`-32001` 为会话或来源无效。拒绝业务邀请与协议错误分开处理。

## 主人命令

封装为 `{"id":"m1","task":"T11-12345678","rev":0,"type":"parse","data":{"text":"帮我带一份饭","source":"mock"}}`。每次用最新响应的版本，消息编号可用 `crypto.randomUUID()`。编号在同一任务中绑定身份和命令内容，同一已成功命令重试返回现状。冲突、过期、无权限或并发写入返回 400，重新读取现状后再决定是否重试。已退出工作台的历史任务不能再次操作。

| 命令 | 示例 data 或约束 |
|---|---|
| `match` | 六个任务字段外加 `approval`，见下方 |
| `reply` | `{"accept":true}`。同款合接可带 `group:[{task,rev},…]`，当前单在前。不同顺路单还须带 `combine:"along"`。所有单都需仍在本人的收件箱 |
| `confirm` | 委托人 `{"pay":15,"meet":true}`，接单人 `{"receive":15,"meet":true}`。服务端要求恰好两个字段 |
| `pickup`、`deliver`、`receive` | 空对象，前两项仅接单人，最后一项仅委托人 |
| `rate` | `{"stars":5,"comment":"谢谢"}`。仅允许 1–5 的整数及固定短评 |
| `edit`、`cancel`、`withdraw` | 取餐前委托人可改版或取消。手动或代接的接单人可在 `confirm`、`agreed` 阶段用 `withdraw` 或 `cancel` 取消，记录 `withdraw`、`unmatched` 和一次 `refund`。`pickup` 生效后双方均不可直接取消 |
| `timeout` | `{"round":1,"final":false}` 由委托人模拟本轮到期，`true` 模拟整单到期 |
| `dispute` | `{"reason":"交接异常"}`，仅限取餐后、结算前的双方 |
| `auto` | 本人当前 `desk.auto` 全部字段加调整后的值，保留原 `revision`。服务端拒绝过期规则 |
| `privacy`、`limits`、`voice` | 分别如 `{"dorm":false,"blocked":["B"]}`、`{"single":50,"daily":100}`、`{"trait":"温柔"}` |

发布命令的 `data` 示例如下，修改表单后须重新勾选。任何未核对的位置或数额均不能冻结和发出邀请。

```json
{
  "pickup": "一食堂", "place": "3栋南门", "item": "一份番茄饭",
  "meal": 12, "fee": 3, "deadline": "12:00",
  "approval": {"freeze": 3, "budget": 15, "pickup": "一食堂", "location": "3栋南门"}
}
```

普通命令不能执行复核裁定。用户视图不含待办案件、规则命中证据或复核日志。实际扣分后，当事人在自己的 `desk.notices` 中收到本人结果和相关本人订单。申诉命令使用 `type: "appeal"`、`data: {noticeId, reason}`，仅接受该账号自己的结果标识以及固定理由。每案仅可申诉一次。

模拟人工复核在独立的 `/00` 后台进行。向 `/api/demo/reviewer` 同源 POST 提交 `action: "login"` 与本次启动的访问码。验证成功后仅在后台页面内存保存临时凭证。后续请求带上 `X-Reviewer`，使用 `action: "list"` 刷新，或提交有效案件编号、版本与裁定。普通账号的 `X-Demo-Owner` 无权调用，旧的 `enter` 请求也无效。`action: "logout"`、再次登录或 30 分钟到期后旧凭证作废。仅用于本机虚构演示。
