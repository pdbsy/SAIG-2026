let db
const volatile = new Map()
export async function openStorage() {
  db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('zhuji-28', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('projects')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('存储被占用'))
  })
}

export function loadProject(key) {
  if (!db) return volatile.get(key)
  return new Promise((resolve, reject) => {
    const request = db.transaction('projects').objectStore('projects').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function saveProject(key, project, revision) {
  if (!db) {
    volatile.set(key, project)
    return
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite')
    const store = tx.objectStore('projects')
    const read = store.get(key)
    let conflict = false
    read.onsuccess = () => {
      if ((read.result?.revision || 0) !== revision) {
        conflict = true
        tx.abort()
      } else {
        store.put(project, key)
      }
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(new Error(conflict ? '其他窗口已更新，请刷新页面' : '保存失败，请检查浏览器可用空间'))
  })
}
