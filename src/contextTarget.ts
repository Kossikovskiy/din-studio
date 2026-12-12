export type ContextTarget={kind:'device'|'wire'|'mount';id:string}|{kind:'canvas'};

export function contextTarget(target:EventTarget|null):ContextTarget|null{
  if(!(target instanceof Element)||!target.closest('svg[aria-label="Рабочее поле щита"]')||target.closest('.locked-object'))return null;
  const hit=target.closest('[data-device],[data-wire],[data-mount],[data-context-wire]');
  if(hit){
    for(const kind of ['device','wire','mount'] as const){
      const id=hit.getAttribute('data-'+kind);
      if(id)return {kind,id};
    }
    const id=hit.getAttribute('data-context-wire');
    if(id)return {kind:'wire',id};
  }
  return {kind:'canvas'};
}
