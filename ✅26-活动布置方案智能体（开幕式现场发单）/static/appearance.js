/* Shared by the standalone SAIG pages. No account, order or API data is stored. */
(() => {
  'use strict'
  const root = document.documentElement
  const key = 'saig.appearance.v1'
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const modes = ['light', 'system', 'dark']
  const themeMeta = document.querySelector('meta[name="theme-color"]')
  const normalize = value => modes.includes(value) ? value : 'system'
  let current = 'system'
  try { current = normalize(localStorage.getItem(key)) } catch { /* private window */ }
  let syncControl = () => {}
  function apply() {
    const tone = current === 'system' ? (system.matches ? 'dark' : 'light') : current
    root.dataset.saigTone = tone
    root.dataset.saigPreference = current
    if (themeMeta) themeMeta.content = tone === 'dark' ? '#151515' : '#f7f7f7'
    syncControl()
  }
  apply()
  if (system.addEventListener) system.addEventListener('change', apply)
  else system.addListener(apply)
  window.addEventListener('storage', e => {
    if (e.key !== key && e.key !== null) return
    current = normalize(e.newValue)
    apply()
  })
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return
    try { current = normalize(localStorage.getItem(key)) } catch {}
    apply()
  })

  function mount() {
    const target = document.querySelector('[data-saig-switch]')
    if (!target || target.shadowRoot) return
    const panel = target.attachShadow({mode:'open'})
    const group = document.createElement('div')
    group.setAttribute('role','radiogroup')
    group.dir = 'ltr'
    const paths = {
      light:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.5 4.5l1.5 1.5M18 18l1.5 1.5M4.5 19.5 6 18M18 6l1.5-1.5',
      dark:'M20.7 14.2A9.3 9.3 0 0 1 9.8 3.3a9.3 9.3 0 1 0 10.9 10.9Z'
    }
    const css = `
      :host{contain:layout style}
      div{position:relative;display:grid;grid-template-columns:repeat(3,1fr);width:100%;height:100%;isolation:isolate}
      div:before{content:"";position:absolute;inset:0 auto 0 0;width:calc(100% / 3);box-sizing:border-box;border:3px solid transparent;border-radius:7px;
        background:var(--af-primary,#303030) padding-box;transform:translateX(100%);transition:transform .16s ease;z-index:-1}
      div[data-mode=light]:before{transform:translateX(0)}
      div[data-mode=dark]:before{transform:translateX(200%)}
      label{display:grid;position:relative;place-items:center;min-width:0;cursor:pointer;user-select:none;
        font:500 14px/20px var(--af-font-body,system-ui);letter-spacing:0;color:var(--af-text,#242424);border-radius:5px;white-space:nowrap}
      input{appearance:none;display:block;position:absolute;inset:0;width:100%;height:100%;cursor:pointer;opacity:0;margin:0;touch-action:manipulation}
      span,svg{grid-area:1/1;pointer-events:none;transition:color .12s}
      input:checked+*{color:var(--af-on-primary,#fff)}
      input:focus-visible+*{outline:2px solid currentColor;outline-offset:3px;border-radius:2px}
      svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
      @media(hover:hover){label:hover:not(:has(:checked)){background:var(--af-surface-subtle,#f0f0f0)}}
      @media(prefers-reduced-motion:reduce){div:before,svg,span{transition:none}}
      @media(forced-colors:active){
        label{forced-color-adjust:none;color:ButtonText}
        div:before{forced-color-adjust:none;background:Highlight padding-box}
        input:checked+*{color:HighlightText}
        input:focus-visible+*{outline-color:currentColor}
      }
    `
    if ('adoptedStyleSheets' in panel && window.CSSStyleSheet && CSSStyleSheet.prototype.replaceSync) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      panel.adoptedStyleSheets = [sheet]
    } else {
      const style = document.createElement('style')
      style.textContent = css
      panel.append(style)
    }
    const controls = modes.map(mode => {
      const label = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'radio'
      input.name = 'saig-appearance'
      input.value = mode
      const mark = mode === 'system' ? document.createElement('span') :
        document.createElementNS('http://www.w3.org/2000/svg','svg')
      mark.setAttribute('aria-hidden','true')
      if (mode !== 'system') {
        mark.setAttribute('viewBox','0 0 24 24')
        const path = document.createElementNS(mark.namespaceURI,'path')
        path.setAttribute('d',paths[mode])
        mark.append(path)
      }
      input.addEventListener('change', event => {
        event.stopPropagation()
        if (!input.checked) return
        current = mode
        try {
          if (current === 'system') localStorage.removeItem(key)
          else localStorage.setItem(key, current)
        } catch { /* Switching still works if storage is disabled. */ }
        apply()
      })
      label.append(input,mark)
      group.append(label)
      return {input,label,mark,mode}
    })
    syncControl = () => {
      const en = root.lang.toLowerCase().startsWith('en')
      const names = en ? ['Light','Follow system','Dark'] : ['浅色','跟随系统','深色']
      group.setAttribute('aria-label',en ? 'Page theme' : '页面主题')
      group.dataset.mode = current
      controls.forEach(({label,input,mark,mode},i) => {
        input.checked = mode === current
        input.setAttribute('aria-label',names[i])
        label.title = input.title = names[i]
        if (mode === 'system') mark.textContent = en ? 'Auto' : '跟随'
      })
    }
    syncControl()
    panel.append(group)
    new MutationObserver(syncControl).observe(root, {attributes:true,attributeFilter:['lang']})
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true})
  else mount()
})()
