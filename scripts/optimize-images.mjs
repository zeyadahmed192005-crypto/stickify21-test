import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {mkdir,readdir,readFile,stat,writeFile} from 'node:fs/promises';
import {basename,extname,join} from 'node:path';

const original='assets/_originals/catalog';
const output='assets/optimized';
const recipe='v1';
const hash=buffer=>createHash('sha256').update(buffer).digest('hex').slice(0,12);
const products=(await readdir(original)).filter(name=>/\.(?:png|jpe?g|webp)$/i.test(name)).sort();
const editorial=(await readdir('assets/editorial')).filter(name=>/\.webp$/i.test(name)).sort();
const jobs=[
  ...products.map(name=>[basename(name,extname(name)),join(original,name),[240,400,800]]),
  ...editorial.map(name=>['collection-'+basename(name,'.webp'),join('assets/editorial',name),[240]]),
  ...(await readdir('assets/mockups')).filter(name=>/\.webp$/i.test(name)).map(name=>['mockup-'+basename(name,'.webp'),join('assets/mockups',name),[480,800]]),
  ...['ANM-15','TEC-03','MEM-29'].map(sku=>['hero-'+sku,'assets/editorial/'+sku+'.webp',[240,320,480,800,1200]]),
  ['logo','logo.jpg',[64,128]],
];
await mkdir(output,{recursive:true});
const manifest={};
const table=[];
let next=0;

async function variant(input,path,signature,width,format,limit){
  const file=join(output,signature+'-'+width+'.'+format).replaceAll('\\','/');
  const current=await stat(file).catch(error=>{if(error.code!=='ENOENT') throw error;});
  if(current && current.mtimeMs>=(await stat(path)).mtimeMs){
    const image=await sharp(file).metadata();
    return {file,width:image.width,height:image.height,bytes:current.size,requested:width,format};
  }
  const defaultQuality=format==='webp'?78:55;
  let quality=defaultQuality;
  let targetWidth=width;
  let result;
  while(true){
    const image=sharp(input).rotate().resize({width:targetWidth,withoutEnlargement:true});
    result=await (format==='webp'?image.webp({quality,alphaQuality:90,effort:5}):image.avif({quality,effort:3}))
      .toBuffer({resolveWithObject:true});
    if(result.data.length<=limit) break;
    quality-=8;
    if(quality<23){
      targetWidth=Math.floor(Math.min(targetWidth,result.info.width)*0.88);
      quality=defaultQuality;
      if(targetWidth<80) throw Error(file+' exceeds '+limit+' bytes.');
    }
  }
  await writeFile(file,result.data);
  return {file,width:result.info.width,height:result.info.height,bytes:result.data.length,requested:width,format};
}

async function processImage([key,path,widths]){
  const input=await readFile(path);
  const source=await sharp(input).metadata();
  const signature=key+'-'+hash(Buffer.concat([input,Buffer.from(recipe)]));
  const results=[];
  for(const width of widths){
    if(results.some(entry=>entry.width===Math.min(width,source.autoOrient?.width||source.width))) continue;
    const limit=key==='logo'?10000:key.startsWith('hero-')?199000:width<=400?59000:149000;
    for(const format of ['webp','avif']) results.push(await variant(input,path,signature,width,format,limit));
  }
  manifest[key]=results;
  const middle=results.find(entry=>entry.format==='webp'&&entry.requested>=400)||results.find(entry=>entry.format==='webp');
  table.push({asset:key,before:source.width+'×'+source.height,beforeKB:(input.length/1000).toFixed(1),after:middle.width+'×'+middle.height,webpKB:(middle.bytes/1000).toFixed(1)});
}

await Promise.all(Array.from({length:4},async()=>{
  while(next<jobs.length){
    const job=jobs[next++];
    await processImage(job);
  }
}));

async function outputSocial(key,files){
  const inputs=await Promise.all(['logo.jpg',...files].map(file=>readFile(file)));
  const name='og-'+key+'-'+hash(Buffer.concat([...inputs,Buffer.from(recipe)]))+'.jpg';
  const file=join(output,name).replaceAll('\\','/');
  if(!(await stat(file).catch(error=>{if(error.code!=='ENOENT') throw error;}))){
    const areas=files.length===1?[[65,80,310,470],[410,65,700,500]]:
      [[65,80,310,470],[415,135,216,355],[643,135,216,355],[871,135,216,355]];
    const composite=await Promise.all(inputs.map(async(input,i)=>{
      const [left,top,width,height]=areas[i];
      return {input:await sharp(input).rotate().resize(width,height,{fit:'contain',background:'#00000000'}).png().toBuffer(),left,top};
    }));
    let quality=80;
    let image;
    do {
      image=await sharp({create:{width:1200,height:630,channels:3,background:'#fafafa'}})
        .composite(composite).jpeg({quality,mozjpeg:true}).toBuffer();
      quality-=8;
    } while(image.length>149000 && quality>=32);
    if(image.length>149000) throw Error(name+' exceeds 149 KB.');
    await writeFile(file,image);
  }
  return file;
}
const social={default:await outputSocial('default',['ANM-15','TEC-03','BOK-01'].map(sku=>'assets/editorial/'+sku+'.webp'))};
let socialIndex=0;
await Promise.all(Array.from({length:4},async()=>{
  while(socialIndex<products.length){
    const file=products[socialIndex++];
    const key=basename(file,extname(file));
    social[key]=await outputSocial(key,[join(original,file)]);
  }
}));
const sort=object=>Object.fromEntries(Object.entries(object).sort(([a],[b])=>a.localeCompare(b)));
const data={images:sort(manifest),social:sort(social)};
await writeFile('images-manifest.json',JSON.stringify(data,null,2)+'\n');
await writeFile('src/data/images-generated.js','// Generated by npm run images.\nexport default '+JSON.stringify(data)+';\n');
console.table(table.sort((a,b)=>a.asset.localeCompare(b)));
