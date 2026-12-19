// Imported source files and their rights records remain in the user's browser.
const databaseName='ja-saig22-originals-v1'
function openStore(){
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('浏览器本机素材库不可用'));return}
    const request=indexedDB.open(databaseName,1)
    request.onupgradeneeded=()=>request.result.createObjectStore('library')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(Error('本机素材库正被另一窗口占用'))
  })
}
export async function loadImportedRecords(){
  const db=await openStore()
  try{
    return await new Promise((resolve,reject)=>{
      const request=db.transaction('library','readonly').objectStore('library').get('items')
      request.onsuccess=()=>resolve(Array.isArray(request.result)?request.result:[])
      request.onerror=()=>reject(request.error)
    })
  }finally{db.close()}
}
export async function writeImportedRecords(items){
  const db=await openStore()
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('library','readwrite')
      tx.objectStore('library').put(items.map(({image,...item})=>item),'items')
      tx.oncomplete=resolve
      tx.onerror=()=>reject(tx.error)
      tx.onabort=()=>reject(tx.error||Error('本机素材写入未完成'))
    })
  }finally{db.close()}
}
