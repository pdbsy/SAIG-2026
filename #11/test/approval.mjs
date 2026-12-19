// Simulate both explicit checkboxes on the final, edited card in positive tests.
export function approved(type,d){
  if(!['match','invite'].includes(type))return d
  return {...d,approval:{budget:d.meal+d.fee,freeze:d.fee,location:d.place,pickup:d.pickup}}
}
