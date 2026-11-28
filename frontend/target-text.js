(function(){
"use strict";
const MONTHS={januari:1,februari:2,maret:3,april:4,mei:5,juni:6,juli:7,agustus:8,september:9,oktober:10,november:11,desember:12};
const VARIANTS={ori:"ori",original:"ori",beef:"beef",spicy:"spicy",cheese:"cheese"};
function parseDate(text){
 const m=String(text).match(/(?:target\\s*)?(\\d{1,2})\\s+([a-z]+)\\s+(\\d{4})/i);
 if(!m)return null;const month=MONTHS[m[2].toLowerCase()];if(!month)return null;
 const d=Number(m[1]),y=Number(m[3]);if(d<1||d>31)return null;
 return y+"-"+String(month).padStart(2,"0")+"-"+String(d).padStart(2,"0");
}
function parse(text){
 const raw=String(text||"").replace(/\\r/g,""),lines=raw.split("\\n");
 const date=parseDate(raw);if(!date)throw new Error("Tanggal tidak ditemukan. Gunakan format: Target 28 November 2026.");
 const outlets=[],globalNotes=[];let current=null,notesSection=false;
 const outletName=line=>{
  const clean=line.trim().replace(/^\\*+|\\*+$/g,"").replace(/\\*$/,"").trim().toLowerCase();
  if(clean==="grand wisata")return "Grand Wisata";
  if(clean==="bekasi timur"||clean==="bektim"||clean==="bekasi timur (bektim)")return "Bektim";
  if(clean==="harapan indah")return "Harapan Indah";
  return null;
 };
 for(const original of lines){
  const line=original.trim();if(!line)continue;
  if(/^target\\s+/i.test(line))continue;
  if(/^\\*?abon\\s+yang\\s+terpakai\\*?$/i.test(line)){current=null;notesSection=true;globalNotes.push("Abon yang terpakai:");continue;}
  const found=outletName(line);
  if(found){current={location:found,ori:0,beef:0,spicy:0,cheese:0,packagingByVariant:{},notes:[]};outlets.push(current);notesSection=false;continue;}
  if(/^total\\s+\\d+\\s+loyang/i.test(line))continue;
  const item=line.match(/^(\\d+)\\s+loyang\\s+(ori|original|beef|spicy|cheese)\\b(.*)$/i);
  if(item&&current){
   const qty=Number(item[1]),variant=VARIANTS[item[2].toLowerCase()];
   current[variant]+=qty;
   const detail=item[3]||"",five=detail.match(/(\\d+)\\s*(?:box\\s*)?isi\\s*5/i),three=detail.match(/(\\d+)\\s*(?:box\\s*)?isi\\s*3/i);
   if(five||three){
    current.packagingByVariant[variant]={enabled:true,box5:five?Number(five[1]):0,box3:three?Number(three[1]):0};
   }
   continue;
  }
  if(current)current.notes.push(line);
  else globalNotes.push(line);
 }
 if(!outlets.length)throw new Error("Bagian outlet tidak ditemukan. Gunakan judul Grand Wisata, Bekasi Timur, atau Harapan Indah.");
 const seen=new Set();
 for(const outlet of outlets){
  if(seen.has(outlet.location))throw new Error("Outlet "+outlet.location+" ditulis lebih dari sekali. Gabungkan target outlet tersebut terlebih dahulu.");
  seen.add(outlet.location);
  outlet.total=["ori","beef","spicy","cheese"].reduce((s,k)=>s+outlet[k],0);
  if(!outlet.total)throw new Error("Target "+outlet.location+" tidak memiliki jumlah loyang.");
  outlet.note=[...outlet.notes,...globalNotes].filter(Boolean).join("\\n");
 }
 const used=outlets.reduce((s,o)=>s+o.total,0);
 return {date,outlets,total:used,globalNotes};
}
window.InsanTargetText={parse};
})();