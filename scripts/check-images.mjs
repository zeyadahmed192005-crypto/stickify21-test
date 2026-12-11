import {readdir,readFile,stat} from 'node:fs/promises';
import {join,relative,resolve,extname} from 'node:path';

const root=resolve(process.argv[2]||'site-build');
const faults=[];
let files=0;
let images=0;

async function check(directory){
  for(const entry of await readdir(directory,{withFileTypes:true})){
    const path=join(directory,entry.name);
    if(entry.isDirectory()){await check(path);continue;}
    if(!entry.isFile()) continue;
    files++;
    const name=relative(root,path);
    const type=extname(name).toLowerCase();
    if(['.png','.jpg','.jpeg','.webp','.avif'].includes(type)){
      images++;
      const bytes=(await stat(path)).size;
      const hero=entry.name.startsWith('hero-');
      const social=entry.name.startsWith('og-');
      const limit=hero?200000:social?150000:/^logo-/.test(entry.name)?10000:type==='.jpg'||type==='.jpeg'||type==='.png'?100000:150000;
      if(bytes>limit) faults.push(name+' exceeds '+limit+' bytes ('+bytes+').');
      if(type==='.png') faults.push(name+' is a deployed PNG.');
    }
    if(!['.html','.js','.css'].includes(type)) continue;
    const source=await readFile(path,'utf8');
    // File input extensions and the user-triggered canvas export are not HTTP references.
    const requests=source.replace(/accept=["']\.png,\.jpg,\.jpeg,\.webp["']/g,'')
      .replace(/["']stickify21-mockup-["']\+\w+\+["']\.png["']/g,'');
    if(/\.png(?=[\s"'?#<),;]|$)/i.test(requests)) faults.push(name+' contains a PNG reference.');
    if(type!=='.html') continue;
    for(const [tag] of source.matchAll(/<img\b[^>]*>/gi)){
      if(!/\balt="[^"]*"/i.test(tag)||!/\bwidth="[1-9]\d*"/i.test(tag)||!/\bheight="[1-9]\d*"/i.test(tag)){
        faults.push(name+' contains an image without alt or dimensions.');
      }
    }
  }
}

await check(root);
if(faults.length){console.error(faults.join('\n'));process.exitCode=1;}
else console.log('Image checks passed across '+files+' files and '+images+' raster assets.');
