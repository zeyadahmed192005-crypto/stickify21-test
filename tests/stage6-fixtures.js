export async function openTransferCheckout(page) {
  await page.goto('/?lang=en');
  await page.locator('#featured-grid article').first().waitFor();
  await page.evaluate(()=>{
    const settings=JSON.parse(localStorage.getItem('stickify21_settings'));
    localStorage.setItem('stickify21_settings',JSON.stringify({...settings,electronicPaymentsConfigured:true,paymentAccounts:[
      {type:'instapay',active:true,handle:'fixture@sample'},
      {type:'vodafone_cash',active:true,number:'01000000002'},
    ]}));
    localStorage.setItem('stickify21_cart',JSON.stringify([{
      id:'transfer-fixture',productId:'stk-anm-15',sku:'ANM-15',type:'sticker',category:'anime',
      name:'Transfer fixture',nameEn:'Transfer fixture',price:25,quantity:1,sizeKey:'small',finish:'matte'
    }]));
  });
  await page.goto('/?lang=en#/checkout');
  await page.reload();
  await page.locator('#buy-name').fill('Demo Guest');
  await page.locator('#buy-phone').fill('01000000001');
  await page.locator('#buy-destination').selectOption('cairo');
  await page.locator('#buy-city').fill('Demo City');
  await page.locator('#buy-address').fill('42 Demo Lane');
}
