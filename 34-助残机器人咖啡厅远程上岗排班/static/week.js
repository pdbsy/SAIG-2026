'use strict';

// Dates represent civil days on the shared demo clock. UTC arithmetic keeps
// their labels independent of the device's time zone and daylight saving.
class WeeklyTimes {
  constructor() {
    this.names = Array.from('一二三四五六日', d => '周' + d);
    this.presets = [['09:00','10:00'], ['10:00','11:00'], ['14:00','15:00'], ['23:30','00:30']];
    this.index = 0;
    this.days = this.names.map((name,i) => {
      const button = document.createElement('button');
      button.onclick = () => runControl(() => this.select(i));
      $('week-days').append(button);
      return button;
    });
    this.times = this.presets.map(([from,to]) => {
      const button = document.createElement('button');
      button.textContent = from + '–' + (to < from ? '次日 ' : '') + to;
      button.onclick = () => runControl(() => this.toggle(from,to));
      $('week-presets').append(button);
      return button;
    });
    $('week-copy').onclick = () => runControl(() => this.copy());
    $('week-undo').onclick = () => runControl(() => this.save(this.undo, '已撤销上一步。', {undo:true}));
    $('week-custom').onclick = () => runControl(voice => {
      const form = $('week-form');
      form.hidden = !form.hidden;
      $('week-custom').setAttribute('aria-expanded',String(!form.hidden));
      $('week-custom').textContent = form.hidden ? '自选时间' : '收起自选时间';
      if (!voice && !form.hidden) $('week-from').focus();
      numberControls();
      return form.hidden ? '已收起。' : '请填写起止时间，也可以说，周一上午九点到十一点。';
    });
    $('week-form').onsubmit = e => {
      e.preventDefault();
      runControl(() => this.add([this.index], $('week-from').value, $('week-until').value, $('week-overnight').checked));
    };
    $('week-list').onclick = event => {
      const remove = event.target.closest('[data-remove-week]');
      if (!remove) return;
      const idx = Number(remove.dataset.removeWeek);
      this.remove([this.plan.slots[idx]]).then(() => {
        const next = $('week-list').querySelectorAll('button');
        (next[idx] || next[idx-1] || this.days[this.index]).focus({preventScroll:true});
      });
    };
  }
  date(i) {
    return new Date(Date.parse(this.plan.monday + 'T00:00:00Z') + i*86400000).toISOString().slice(0,10);
  }
  slot(i,from,to,night) {
    return {start:this.date(i)+'T'+from+':00', end:this.date(i+Number(night))+'T'+to+':00'};
  }
  label(slot) {
    const i = (new Date(slot.start+'Z').getUTCDay()+6)%7;
    const night = slot.start.slice(0,10)!==slot.end.slice(0,10);
    return this.names[i]+' '+time(slot.start)+' 至 '+(night ? '次日 ' : '')+time(slot.end);
  }
  status(text='',error=false) {
    $('week-status').textContent = text;
    $('week-status').classList.toggle('error',error);
    if (error) $('week-status').scrollIntoView({block:'nearest'});
    return text;
  }
  render(plan) {
    if (!plan || JSON.stringify(this.plan) === JSON.stringify(plan)) return;
    if (plan.monday !== this.plan?.monday) {
      this.index = 0;
      $('week-form').hidden = true;
      $('week-custom').setAttribute('aria-expanded','false');
      $('week-custom').textContent = '自选时间';
    }
    this.plan = plan;
    this.undo = null;
    $('week-undo').hidden = true;
    $('week').hidden = false;
    $('week-dates').textContent = day(this.date(0))+' 至 '+day(this.date(6));
    $('week-copy').disabled = !plan.previous.length;
    $('week-source').textContent = plan.previous.length ?
      '将本周的 '+plan.previous.length+' 个时段复制到下周，替换已选时段，可撤销。' : '上一周没有可复制时段。';
    this.days.forEach((button,i) => {
      const date = this.date(i);
      const count = plan.slots.filter(s => s.start.startsWith(date)).length;
      const small = document.createElement('span');
      small.textContent = Number(date.slice(8)) + '日';
      button.replaceChildren(this.names[i],small);
      button.classList.toggle('has-time',!!count);
      button.setAttribute('aria-label',this.names[i]+'，'+day(date)+'，'+(count ? '已选'+count+'个时段' : '未选择时段'));
    });
    $('week-count').textContent = plan.slots.length ? '已选 '+plan.slots.length+' 个时段' : '还没选择时段';
    $('week-list').replaceChildren(...plan.slots.map((slot,i) => {
      const item = document.createElement('li'), button = document.createElement('button');
      const title = this.label(slot);
      button.dataset.removeWeek = i;
      button.textContent = '移除';
      button.setAttribute('aria-label','移除'+title);
      item.append(title,button);
      return item;
    }));
    this.status();
    this.select(this.index);
  }
  select(i) {
    this.index = i;
    this.days.forEach((button,n) => button.setAttribute('aria-pressed',String(n===i)));
    $('slot-title').textContent = this.names[i]+'可工作时间';
    this.times.forEach((button,n) => {
      const [from,to] = this.presets[n];
      const slot = this.slot(i,from,to,to<from);
      button.setAttribute('aria-pressed',String(!!this.covering(slot)));
      button.setAttribute('aria-label',this.label(slot));
    });
    return '已选'+this.names[i]+'。可以说，上午九点到十一点。';
  }
  find(slot) {
    return this.plan.slots.find(s => s.start===slot.start && s.end===slot.end);
  }
  covering(slot) {
    return this.plan.slots.find(s => s.start<=slot.start && slot.end<=s.end);
  }
  async save(slots, message, {copy=false, undo=false}={}) {
    if (pending || !slots) return this.status('正在保存，请稍等。');
    const {monday,previous,slots:before} = this.plan;
    $('week').setAttribute('aria-busy','true');
    try {
      const response = await action('week', {monday,before,...(copy ? {copy:true,previous} : {slots})});
      if (!response) return this.status('请稍后再试。',true);
      if (JSON.stringify(before) === JSON.stringify(this.plan.slots)) return this.status('下周时段没有变化。');
      this.undo = undo ? null : before;
      $('week-undo').hidden = !this.undo;
      numberControls();
      if (undo) this.days[this.index].focus({preventScroll:true});
      return this.status(message);
    } catch(error) {
      return this.status(error.message,true);
    } finally {
      $('week').removeAttribute('aria-busy');
    }
  }
  copy() {
    if (!this.plan.previous.length) return this.status('上一周没有可复制的时段。');
    const first = this.plan.previous[0].start;
    this.select((new Date(first+'Z').getUTCDay()+6)%7);
    const info = this.plan.previous.length===1 ? this.label(this.plan.previous[0]) : this.plan.previous.length+' 个时段';
    return this.save([], '已复制上一周，'+info+'。',{copy:true});
  }
  toggle(from,to) {
    const slot = this.slot(this.index,from,to,to<from);
    const saved = this.covering(slot);
    if (!saved) return this.add([this.index],from,to,to<from);
    // A copied 09:00–11:00 window covers two buttons. Unticking one
    // preserves the rest, including any custom minutes on either side.
    const next = this.plan.slots.filter(s=>s!==saved);
    if (saved.start<slot.start) next.push({start:saved.start,end:slot.start});
    if (slot.end<saved.end) next.push({start:slot.end,end:saved.end});
    return this.save(next,'已移除'+this.label(slot)+'。');
  }
  add(days,from,to,night) {
    if (!from || !to || (!night && to<=from) || (night && to>from))
      return this.status('请检查起止时间。跨夜请选择或说“次日”。',true);
    const additions = days.map(i=>this.slot(i,from,to,night)).filter(s=>!this.covering(s));
    if (!additions.length) return this.status('这个时段已经选好了。');
    const label = additions.length===1 ? this.label(additions[0]) :
      days.map(i=>this.names[i]).join('、')+' '+from+' 至 '+(night?'次日 ':'')+to;
    return this.save([...this.plan.slots,...additions], '已保存'+label+'。');
  }
  async remove(items) {
    if (!items.length) return this.status('没有找到对应的时段。');
    const next = this.plan.slots.filter(s=>!items.includes(s));
    return this.save(next, '已移除'+(items.length===1 ? this.label(items[0]) : items.length+' 个时段')+'。');
  }
  command(text) {
    if (!this.plan) return null;
    const phrase = text.replace(/複製|復制/g,'复制').replace(/(?:星期|礼拜|禮拜|週)/g,'周')
      .replace(/下(?:一?个|一)?周+/g,'下周').replace(/周天/g,'周日')
      .replace(/^(?:下周)?(?:的)?(工作日|每天)/,'$1').replace(/周([1-7])/g,(_,d)=>this.names[d-1])
      .replace(/(周[一二三四五六])(到|至)([二三四五六日])(?=上午|下午|晚上|早上|中午|凌晨|从)/,'$1$2周$3');
    if (/^(?:一键)?(?:复制|沿用|照搬)(?:上|上一|这|本)周(?:的)?(?:可工作时间|工作时间|时间|时段|排班)?(?:到下周)?$/.test(phrase)) {
      $('week').scrollIntoView({block:'start'});
      return $('week-copy').disabled ? this.copy() : press($('week-copy'));
    }
    if (/^(?:撤销|撤回)(?:上一步|上次操作|上次选择|刚才的操作|刚才的选择|复制)?$/.test(phrase))
      return this.undo ? press($('week-undo')) : '还没有可撤销的时段操作。';
    if (/^(?:打开|查看|读出|朗读|填写|设置|选择)?下周(?:的)?(?:可工作|工作|上班|可用)?(?:时间段|时段|时间|安排|排班表?)?$/.test(phrase)) {
      $('week').scrollIntoView({block:'start'});
      if (phrase.includes('排班')) return $('week-roster').textContent || '下周暂时没有排班。';
      return this.plan.slots.length ? '下周已选。'+this.plan.slots.map(s=>this.label(s)).join('。') :
        '下周还没有选择时段。可以说，下周一上午九点到十一点，或者复制上一周。';
    }
    const input = phrase.replace(/^(?:设置|填写|添加|安排|选|我)?(?:下周的?工作时间是?)?/,'');
    const remove = /^(?:移除|删除|清除)/.test(input);
    let tail = input.replace(/^(?:移除|删除|清除)/,'');
    const match = tail.match(/^(?:下)?(周[一二三四五六日](?:(?:到|至|和|跟|以及|还有)?(?:下)?周[一二三四五六日])*|工作日|周末|每天)/);
    const days = [];
    if (match) {
      const group = match[1];
      tail = tail.slice(match[0].length);
      if (group==='每天') days.push(0,1,2,3,4,5,6);
      else if (group==='工作日') days.push(0,1,2,3,4);
      else if (group==='周末') days.push(5,6);
      else {
        for (const [,join,name] of group.matchAll(/(到|至)?(?:下)?(周[一二三四五六日])/g)) {
          const i = this.names.indexOf(name);
          if (join && i<=days.at(-1)) return '请从周一到周日按顺序说出日期范围。';
          if (join) for (let j=days.at(-1)+1;j<i;j++) days.push(j);
          if (!days.includes(i)) days.push(i);
        }
      }
      if (!tail && days.length===1 && !remove) return press(this.days[days[0]]);
    } else {
      days.push(this.index);
      if (!/^(?:上午|早上|下午|晚上|中午|凌晨|[零〇一二两三四五六七八九十\d]+[点时])/.test(tail)) return null;
    }
    const focus = () => {
      this.select(days[0]);
      $('week').scrollIntoView({block:'start'});
    };
    if (match && (/^(?:都)?休息$/.test(tail) || (remove && !tail))) {
      focus();
      return this.remove(this.plan.slots.filter(slot=>days.some(i=>slot.start.startsWith(this.date(i)))));
    }
    tail = tail.replace(/^(?:我)?(?:可以上班|可以工作|可工作时间|工作时间|可用时间|上班时间|有空)?(?:是|从)?/,'')
      .replace(/(?:我)?(?:可以上班|可以工作|有空|能上班|上班|工作)$/,'');
    const range = tail.match(/^(.+?)(?:到|至|[-–~])((?:次日|第二天|隔天)?)(.+)$/);
    if (!range) return match ? '请说完整的时段，例如，下周一上午九点到十一点。' : null;
    const parse = value => clockValue(value.replace(/^凌晨(?:十二|12)点/,'零点').replace(/^凌晨/,''), this.plan.monday)?.slice(11);
    const from = parse(range[1]);
    let end = range[3];
    if (!range[2] && /^(下午|晚上)/.test(range[1]) && !/^(上午|下午|早上|晚上|中午|凌晨)/.test(end))
      end = range[1].slice(0,2) + end;
    const to = parse(end);
    if (!from || !to) return match ? '请说清楚开始和结束时间。' : null;
    const night = !!range[2] || (/^晚上/.test(range[1]) && /^凌晨/.test(end));
    focus();
    if (remove) return this.remove(days.map(i=>this.find(this.slot(i,from,to,night))).filter(Boolean));
    return this.add(days,from,to,night);
  }
}
