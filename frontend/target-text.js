(function(){
"use strict";
const MONTHS={januari:1,februari:2,maret:3,april:4,mei:5,juni:6,juli:7,agustus:8,september:9,oktober:10,november:11,desember:12};
const VARIANTS={ori:"ori",original:"ori",beef:"beef",spicy:"spicy",cheese:"cheese"};
function parseDate(text){
 const m=String(text).match(/(?:target\s*)?(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
 if(!m)return null;const month=MONTHS[m[2].toLowerCase()];if(!month)return null;
 const d=Number(m[1]),y=Number(m[3]);if(d<1||d>31)return null;
 return y+"-"+String(month).padStart(2,"0")+"-"+String(d).padStart(2,"0");
}
function defaultPackaging(trays){const base=Math.max(0,Math.floor(Number(trays)||0))*2,exchanges=Math.floor(base/5);return {box5:base+exchanges*3,box3:base-exchanges*5};}
function packagingIsBalanced(trays,box5,box3){return Number.isSafeInteger(trays)&&trays>=0&&Number.isSafeInteger(box5)&&box5>=0&&Number.isSafeInteger(box3)&&box3>=0&&box5*5+box3*3===trays*16;}
function parse(text){
 const raw=String(text||"").replace(/\r/g,""),lines=raw.split("\n");
 const date=parseDate(raw);if(!date)throw new Error("Tanggal tidak ditemukan. Gunakan format: Target 28 November 2026.");
 const outlets=[],globalNotes=[];let current=null;
 const outletName=line=>{
  const clean=line.trim().replace(/^\*+|\*+$/g,"").replace(/\*$/,"").trim().toLowerCase();
  if(clean==="grand wisata")return "Grand Wisata";
  if(clean==="bekasi timur"||clean==="bektim"||clean==="bekasi timur (bektim)")return "Bektim";
  if(clean==="harapan indah")return "Harapan Indah";
  return null;
 };
 for(const original of lines){
  const line=original.trim();if(!line)continue;
  if(/^target\s+/i.test(line))continue;
  if(/^\*?abon\s+yang\s+terpakai\*?$/i.test(line)){current=null;globalNotes.push("Abon yang terpakai:");continue;}
  const found=outletName(line);
  if(found){current={location:found,ori:0,beef:0,spicy:0,cheese:0,packagingByVariant:{},notes:[]};outlets.push(current);continue;}
  const totalLine=line.match(/^total\s+\d+\s+loyang\b(.*)$/i);if(totalLine){if(current&&totalLine[1].trim())current.notes.push(totalLine[1].trim());continue;}
  const item=line.match(/^(\d+)\s+loyang\s+(ori|original|beef|spicy|cheese)\b(.*)$/i);
  if(item&&current){
   const qty=Number(item[1]),variant=VARIANTS[item[2].toLowerCase()];
   const previousQty=current[variant]||0;
   const previousPack=current.packagingByVariant[variant]||{...defaultPackaging(previousQty),enabled:false};
   const detail=item[3]||"",five=detail.match(/(\\d+)\\s*(?:box\\s*)?isi\\s*5/i),three=detail.match(/(\\d+)\\s*(?:box\\s*)?isi\\s*3/i);
   const hasCustomPackaging=!!(five||three);
   const linePack=hasCustomPackaging?{box5:five?Number(five[1]):0,box3:three?Number(three[1]):0}:defaultPackaging(qty);
   current[variant]+=qty;
   current.packagingByVariant[variant]={
    enabled:previousPack.enabled||hasCustomPackaging,
    box5:previousPack.box5+linePack.box5,
    box3:previousPack.box3+linePack.box3
   };
   continue;
  }
  if(current)current.notes.push(line);else globalNotes.push(line);
 }
 if(!outlets.length)throw new Error("Bagian outlet tidak ditemukan. Gunakan judul Grand Wisata, Bekasi Timur, atau Harapan Indah.");
 const seen=new Set();
 for(const outlet of outlets){
  if(seen.has(outlet.location))throw new Error("Outlet "+outlet.location+" ditulis lebih dari sekali. Gabungkan target outlet tersebut terlebih dahulu.");
  seen.add(outlet.location);
  outlet.total=["ori","beef","spicy","cheese"].reduce((s,k)=>s+outlet[k],0);
  if(!outlet.total)throw new Error("Target "+outlet.location+" tidak memiliki jumlah loyang.");
  for(const key of ["ori","beef","spicy","cheese"]){const qty=outlet[key]||0;if(!qty)continue;const custom=outlet.packagingByVariant[key],normal=defaultPackaging(qty);if(!custom)outlet.packagingByVariant[key]={enabled:false,box5:normal.box5,box3:normal.box3};else if(!packagingIsBalanced(qty,custom.box5,custom.box3))throw new Error("Request kemasan "+key+" di "+outlet.location+" tidak sesuai dengan "+(qty*16)+" potong roti.");}
  outlet.note=[...outlet.notes,...globalNotes].filter(Boolean).join("\n");
 }
 return {date,outlets,total:outlets.reduce((s,o)=>s+o.total,0),globalNotes};
}
window.InsanTargetText={parse};
})();