"use strict";
// 同源标签页共用模拟房间。角色令牌只保留在当前页面内存中。
const demo = (() => {
  let token, room;
  const roomKey = "saig14.room.v2";
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("saig14-refresh") : null;
  async function api(path, data, headers = {}) {
    if (token) headers["X-SAIG14-Session"] = token;
    const options = {headers, cache:"no-store"};
    if (data !== undefined) {
      headers["Content-Type"] = "application/json";
      options.method = "POST";
      options.body = JSON.stringify(data);
    }
    let response;
    try {
      response = await fetch("/api/"+path,options);
    } catch {
      throw new Error("未收到本机服务响应，请检查连接并刷新核对。");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "服务暂不可用，请刷新后重试");
    if (result.state && path !== "session") channel?.postMessage("changed");
    return result;
  }
  async function connect(role, code) {
    const open = async () => {
      const headers = {"X-SAIG14-View":role};
      if (code) headers["X-SAIG14-Review-Code"] = code;
      const existing = localStorage.getItem(roomKey);
      if (existing) headers["X-SAIG14-Room"] = existing;
      const result = await api("session",{},headers);
      token = result.session;
      room = result.room;
      if (existing !== room) localStorage.setItem(roomKey,room);
      return result.state;
    };
    return navigator.locks ? navigator.locks.request(roomKey,open) : open();
  }
  function watch(update,onError) {
    const refresh = async () => {
      try {
        if (room !== localStorage.getItem(roomKey)) return location.reload();
        update(await api("state"));
      } catch (error) { onError(error.message); }
    };
    if (channel) channel.onmessage = refresh;
    addEventListener("pageshow",event => { if (event.persisted) refresh(); });
    document.addEventListener("visibilitychange",() => { if (!document.hidden) refresh(); });
  }
  // 草稿只属于本页、本轮、本人。重演后服务端会换发评价许可。
  const drafts = new Map();
  function rating(item, title, step, onSend, initial = 0) {
    const permit = item.turn.permit;
    const form = document.createElement("form");
    form.className = "rating-form";
    form.setAttribute("aria-label",title);
    form.innerHTML = `
      <div class="prompt"><strong></strong><small></small></div>
      <small class="visibility">双方提交后互见星级，每人限评一次。</small>
      <div class="rate-row">
        <div class="star-input" role="group"></div>
        <button type="submit" class="primary submit-rating"></button>
      </div>
      <div class="rate-error" role="alert" tabindex="-1" hidden></div>`;
    form.querySelector("strong").textContent = title;
    form.querySelector("small").textContent = step;
    const group = form.querySelector(".star-input"), send = form.querySelector(".submit-rating");
    const message = form.querySelector(".rate-error");
    group.setAttribute("aria-label",title+"，可用左右方向键选择");
    let value = drafts.get(item.id)?.permit === permit ? drafts.get(item.id).stars : initial;
    function display() {
      [...group.children].forEach((button,i) => {
        button.classList.toggle("chosen",i < value);
        button.setAttribute("aria-pressed",String(i+1 === value));
        button.firstChild.textContent = i < value ? "★" : "☆";
        button.tabIndex = i === (value || 1)-1 ? 0 : -1;
      });
      send.disabled = !value;
      send.textContent = value ? "提交 "+value+" 星" : "选星后提交";
    }
    for (let stars = 1; stars <= 5; stars++) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "star";
      button.setAttribute("aria-label",stars+"星");
      button.append(document.createElement("span"),String(stars));
      button.onclick = () => {
        value = stars;
        drafts.set(item.id,{permit,stars});
        message.hidden = true;
        display();
      };
      button.onkeydown = event => {
        const index = {ArrowRight:stars,ArrowLeft:stars-2,Home:0,End:4}[event.key];
        if (index === undefined) return;
        event.preventDefault();
        const next = group.children[Math.max(0,Math.min(4,index))];
        next.focus();
        next.click();
      };
      group.append(button);
    }
    display();
    form.onsubmit = async event => {
      event.preventDefault();
      if (!value || send.disabled) return;
      document.getElementById("notice").hidden = true;
      form.querySelectorAll("button").forEach(b => b.disabled = true);
      send.textContent = "提交中…";
      message.hidden = true;
      try {
        if (await onSend(value)) drafts.delete(item.id);
      } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
        message.focus();
      } finally {
        form.querySelectorAll("button").forEach(b => b.disabled = false);
        display();
      }
    };
    return form;
  }
  function scoreSummary(profile) {
    const summary = document.createElement("strong");
    for (const text of ["有效双评 "+profile.C+" 单","本人违约 "+profile.B+" 单","收到 "+profile.S+" 星"]) {
      const field = document.createElement("span");
      field.textContent = text;
      summary.append(field);
    }
    return summary;
  }
  return {api,connect,watch,rating,scoreSummary};
})();
