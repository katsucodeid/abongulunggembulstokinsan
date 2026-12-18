const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname, "../../frontend/target-text.js"), "utf8");
const context = { window: {} };
vm.runInNewContext(source, context);
const parse = context.window.InsanTargetText.parse;

const sample = `Target 28 November 2026

*Grand Wisata*
6 loyang ori
3 loyang spicy
6 loyang beef
3 loyang cheese

Total 18 loyang
Max jam 8 antar zidan

Bekasi Timur*
6 loyang ori
3 loyang cheese
3 loyang spicy
3 loyang beef (9 isi 5, 1 isi 3)

Total 15 loyang max jam 09.00

Pak abdul ngaduk 21 kg

*Abon yang terpakai*
6kg ori
2kg spicy
3kg beef

*Konfirmasi jika ada pemakaian abon diluar target*

KALO SORE KIRA KIRA UDAHAN DIKIT LANGSUNG KONFIRMASI LAGI UNTUK NGEROLL LAGI*

@semangat`;

test("parses date, outlets, variants, totals and free-form notes", () => {
  const result = parse(sample);
  assert.equal(result.date, "2026-11-28");
  assert.equal(result.total, 33);
  assert.equal(result.outlets.length, 2);
  assert.equal(result.outlets[0].location, "Grand Wisata");
  assert.deepEqual(
    ["ori", "spicy", "beef", "cheese"].map(key => result.outlets[0][key]),
    [6, 3, 6, 3]
  );
  assert.equal(result.outlets[1].location, "Bektim");
  assert.equal(result.outlets[1].beef, 3);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.outlets[1].packagingByVariant.beef)),
    { enabled: true, box5: 9, box3: 1 }
  );
  assert.match(result.outlets[0].note, /Max jam 8 antar zidan/);
  assert.match(result.outlets[1].note, /6kg ori/);
  assert.match(result.outlets[1].note, /Pak abdul ngaduk 21 kg/);
});

test("rejects text without a recognized target date or outlet", () => {
  assert.throws(() => parse("Grand Wisata\n2 loyang ori"), /Tanggal tidak ditemukan/);
  assert.throws(() => parse("Target 28 November 2026\n2 loyang ori"), /Bagian outlet tidak ditemukan/);
});


test("uses general packaging conversion while preserving 16 pieces per tray", () => {
  const one = parse("Target 18 November 2026\\n\\nGrand Wisata\\n1 loyang ori");
  assert.deepEqual(JSON.parse(JSON.stringify(one.outlets[0].packagingByVariant.ori)), { enabled: false, box5: 2, box3: 2 });
  const three = parse("Target 18 November 2026\\n\\nGrand Wisata\\n3 loyang ori");
  assert.deepEqual(JSON.parse(JSON.stringify(three.outlets[0].packagingByVariant.ori)), { enabled: false, box5: 9, box3: 1 });
});
test("accepts balanced custom exchanges and rejects lost or extra pieces", () => {
  const normal = parse("Target 18 November 2026\\n\\nGrand Wisata\\n3 loyang ori (9 isi 5, 1 isi 3)");
  assert.deepEqual(JSON.parse(JSON.stringify(normal.outlets[0].packagingByVariant.ori)), { enabled: true, box5: 9, box3: 1 });
  const exchangedBack = parse("Target 18 November 2026\\n\\nGrand Wisata\\n3 loyang ori (6 isi 5, 6 isi 3)");
  assert.deepEqual(JSON.parse(JSON.stringify(exchangedBack.outlets[0].packagingByVariant.ori)), { enabled: true, box5: 6, box3: 6 });
  assert.throws(() => parse("Target 18 November 2026\\n\\nGrand Wisata\\n3 loyang ori (9 isi 5)"), /tidak sesuai/);
});
