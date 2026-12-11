export function isLiveStore() {
  return typeof document!=='undefined' && document.querySelector('meta[name="stickify21-live-store"]')?.content==='enabled';
}

async function request(path,init) {
  const response=await fetch('/api/store/'+path,{cache:'no-store',...init});
  const result=await response.json().catch(()=>null);
  if (!response.ok || !result) throw new Error(result?.error||'buySaveError');
  return result;
}

export const liveStoreSettings=()=>request('config');

export function submitLiveOrder(order,receipt) {
  const data=new FormData();
  data.set('order',JSON.stringify({
    ...order,
    items:order.items.map(({type,productId,quantity,sizeKey,finish,packSize,items,preview})=>({
      type,productId,quantity,sizeKey,finish,packSize,
      ...(preview?{previewPlaced:true}:{}),
      ...(type==='pack'&&Array.isArray(items)?{items:items.map(part=>({
        productId:part.productId,sizeKey:part.sizeKey,finish:part.finish,
      }))}:{}),
    })),
  }));
  if (receipt) data.set('receipt',receipt);
  return request('checkout',{method:'POST',body:data});
}

export const trackLiveOrder=(id,phone)=>request('track',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,phone}),
});
