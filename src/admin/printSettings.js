import { escapeHtml } from '../utils/escape.js';
import { PRINT_PAYMENTS, quotePrint, validatePrintConfig } from '../domain/studios.js';
import { option, paymentLabel } from '../storefront/studioUi.js';

const dimensionFields=[['minWidth','Minimum width'],['maxWidth','Maximum width'],['minHeight','Minimum height'],['maxHeight','Maximum height']];
const asMoney = value => Number.isSafeInteger(value)?value/100:'';
const numberField = (name,label,value,step,min) => `<label>${label}<input name="${name}" type="number" step="${step}" min="${min}" value="${escapeHtml(value)}"></label>`;

function priceRow(rule={},tier={}) {
  return `<fieldset class="print-owner-row" data-print-rule>
    <label>Material<input type="text" name="tierMaterial" required value="${escapeHtml(rule.material)}"></label>
    <label>Cut<select name="tierCut">${option('','Select cut')}${option('die-cut','Die-cut',rule.cut)}${option('kiss-cut','Kiss-cut',rule.cut)}</select></label>
    <label>Finish<select name="tierFinish">${option('','Select finish')}${option('matte','Matte',rule.finish)}${option('glossy','Glossy',rule.finish)}</select></label>
    ${numberField('tierMinimum','Minimum quantity',tier.min,1,10)}
    ${numberField('tierUnit','Base per piece (EGP)',asMoney(tier.unit),'.01',0)}
    ${numberField('tierArea','Per cm² per piece (EGP)',asMoney(tier.area),'.01',0)}
    <button type="button" data-print-setting-remove>Remove tier</button>
  </fieldset>`;
}

export function mountPrintSettings(root, config, save) {
  const data=validatePrintConfig(config)?config:{};
  const rules=(data.rules ?? []).flatMap(rule=>rule.tiers.map(tier=>priceRow(rule,tier)));
  root.innerHTML=`<form id="print-owner-form">
    <h3>Custom printing prices</h3>
    <p>Use only confirmed production limits and rates. Custom checkout is unavailable until this configuration is complete.</p>
    <div class="print-owner-dims">
      ${dimensionFields.map(([name,label])=>numberField(name,label+' (cm)',data[name],'any',.01)).join('')}
      ${numberField('setup','Setup charge (EGP)',asMoney(data.setup),'.01',0)}
      ${numberField('minCharge','Minimum charge (EGP)',asMoney(data.minCharge),'.01',0)}
    </div>
    <fieldset class="print-owner-pay"><legend>Allowed payment methods</legend>
      ${PRINT_PAYMENTS.map(method=>`<label><input type="checkbox" name="allowedPayment" value="${method}" ${data.paymentMethods?.includes(method)?'checked':''}> ${paymentLabel(method)}</label>`).join('')}
    </fieldset>
    <p>Add one row for each material, cut, finish and minimum quantity. Enter a base price per piece, a price per square centimeter, or both.</p>
    <div class="print-owner-rows">${rules.join('') || priceRow()}</div>
    <div class="print-owner-actions"><button type="button" data-print-setting-add>Add tier</button><button type="submit">Save custom pricing</button></div>
    <p data-print-price-preview aria-live="polite">Fill in the dimensions, a payment method and a price tier to preview a quote.</p>
    <p class="print-owner-status" role="status"></p>
  </form>`;
  const form=root.querySelector('form');
  form.addEventListener('click',event=>{
    if(event.target.closest('[data-print-setting-add]')) {
      const rows=form.querySelector('.print-owner-rows');
      rows.insertAdjacentHTML('beforeend',priceRow());
      rows.lastElementChild.querySelector('input').focus();
    }
    if(event.target.closest('[data-print-setting-remove]')) {
      event.target.closest('[data-print-rule]').remove();
      form.querySelector('[data-print-setting-add]').focus();
      renderPreview();
    }
  });
  function readConfig() {
    const pay=new FormData(form).getAll('allowedPayment');
    const minor=value=>Math.round(Number(value)*100);
    const rulesByKey=new Map();
    for (const row of form.querySelectorAll('[data-print-rule]')) {
      const read=name=>row.querySelector('[name='+name+']').value.trim();
      const material=read('tierMaterial');
      const cut=read('tierCut');
      const finish=read('tierFinish');
      const key=JSON.stringify([material,cut,finish]);
      const rule=rulesByKey.get(key) || {material,cut,finish,tiers:[]};
      rule.tiers.push({min:Number(read('tierMinimum')),unit:minor(read('tierUnit')),area:minor(read('tierArea'))});
      rulesByKey.set(key,rule);
    }
    return {
      ...Object.fromEntries(dimensionFields.map(([name])=>[name,Number(form.elements[name].value)])),
      setup:minor(form.elements.setup.value),minCharge:minor(form.elements.minCharge.value),
      paymentMethods:pay,rules:[...rulesByKey.values()],
    };
  }
  function renderPreview() {
    const config=readConfig();
    const output=form.querySelector('[data-print-price-preview]');
    if (!validatePrintConfig(config)) {
      output.textContent='Fill in the dimensions, a payment method and a price tier to preview a quote.';
      return;
    }
    const rule=config.rules[0];
    const quantity=Math.min(...rule.tiers.map(tier=>tier.min));
    const width=config.minWidth, height=config.minHeight;
    const quote=quotePrint({...rule,quantity,width,height},config);
    output.textContent=quote.ok
      ? `${rule.material}, ${rule.cut}, ${rule.finish} · ${quantity} pieces at ${width} × ${height} cm · ${(quote.total/100).toFixed(2)} EGP`
      : 'No quote is available for this tier.';
  }
  form.addEventListener('input',renderPreview);
  renderPreview();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const status=form.querySelector('.print-owner-status');
    const result=readConfig();
    if (!validatePrintConfig(result)) {
      status.textContent='Enter valid dimensions, at least one payment method, and complete price tiers with distinct quantity thresholds.';
      return;
    }
    const button=form.querySelector('[type=submit]');
    button.disabled=true;
    try {
      await save(result);
      status.textContent='Custom printing settings saved.';
    } catch { status.textContent='Could not save custom printing settings.'; }
    finally { button.disabled=false; }
  });
}
