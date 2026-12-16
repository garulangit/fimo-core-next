// Audit visual pada DB sekali pakai, setelah build. Tidak memakai akun atau alamat staging.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:net";
import { Pool } from "pg";

const base = new URL(process.env.TEST_DATABASE_URL);
assert.equal(base.hostname, "127.0.0.1");
const name = "ux_" + randomUUID().replaceAll("-", "");
const database = new URL("/" + name, base).href;
const admin = new Pool({ connectionString: base.href });
const db = new Pool({ connectionString: database });
const origin = "http://127.0.0.1:14632";
const api = "http://127.0.0.1:3001";
const env = { ...process.env, WEB_ORIGIN: origin, API_INTERNAL_URL: api, DATABASE_URL: database };
const services = [];
const session = randomBytes(32).toString("hex");

async function start(args, url, status) {
  const child = spawn(process.execPath, args, { env, stdio: ["ignore", "ignore", "inherit"] });
  services.push(child);
  for (let i = 0; i < 180; i++) {
    assert.equal(child.exitCode, null);
    try { if ((await fetch(url)).status === status) return; } catch { /* startup */ }
    await sleep(150);
  }
  throw Error("Layanan lokal belum siap");
}

async function post(path, body) {
  const response = await fetch(api + "/api/claim/" + path, {
    method: "POST", headers: { origin, cookie: "fimo_session=" + session, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  assert(response.ok, path + " " + response.status);
  return (await response.json()).id;
}

let created = false;
try {
  for (const port of [3001, 14632]) {
    const probe = createServer();
    probe.listen(port, "127.0.0.1");
    await once(probe, "listening");
    await new Promise(resolve => probe.close(resolve));
  }
  await admin.query("CREATE DATABASE " + name);
  created = true;
  await start(["dist/api/main.js"], api + "/api/session", 401);
  const user = (await db.query("INSERT INTO staff(username,display_name,role) VALUES('sintetis','Staf Uji','superadmin') RETURNING id")).rows[0].id;
  await db.query("INSERT INTO staff_sessions VALUES($1,$2,now()+interval '1 hour')", [createHash("sha256").update(session).digest("hex"), user]);
  const reader = (await db.query("INSERT INTO staff(username,display_name,role) VALUES('pembaca_ux','Pembaca Uji','custom') RETURNING id")).rows[0].id;
  await db.query(`INSERT INTO operasional_fakta(periode,trayek,metrik,nilai)
    SELECT periode, 'Uji 1A', metrik, nilai FROM generate_series(date '2025-01-01', date '2025-06-01', interval '1 month') AS periode
    CROSS JOIN (VALUES ('load_factor',52),('ritase',123),('headway_menit',13),('kecepatan_kmj',22),
      ('rtt_menit',85),('km_tempuh',3121),('penumpang',8502)) AS sample(metrik,nilai)`);
  await db.query("INSERT INTO operasional_transaksi VALUES ('2025-06-01','Kartu Uji',8234)");
  const brands = ["Sora Kopi", "Sepeda Nusa", "Pasar Pagi", "Museum Kertas", "Ruang Baca", "Pekan Musik", "Layar Kota"];
  for (const [i, brand] of brands.entries()) {
    const group = (await db.query(`INSERT INTO booking_groups(reference_no,brand_name,company_name,start_date,end_date)
      VALUES($1,$2,$3,booking_today()+$4::int,booking_today()+$4::int+89) RETURNING id`,
      ["SYN-00" + i, brand, "Studio Uji " + (i + 1), (i - 4) * 20])).rows[0].id;
    for (let j = 0; j <= i % 3; j++) {
      const bus = (await db.query(`INSERT INTO buses(no_polisi,bus_type,route) VALUES($1,'Bus Besar',$2) RETURNING id`,
        ["SYN " + i + j + " UX", i + "A"])).rows[0].id;
      await db.query(`INSERT INTO booking_details(group_id,bus_id,placement,status,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$5)`, [group, bus, ["FULL_BODY","SIDE_BODY","BACK_BODY"][i%3], i > 4 ? "BOOKING" : i === 4 ? "PROSES" : "BERJALAN", user]);
    }
  }
  const vehicle = await post("master", { _entity: "vehicle", code: "T", name: "Armada Uji" });
  const regulation = await post("master", { _entity: "regulation", code: "R", title: "Aturan Uji" });
  await post("master", { _entity: "category", vehicle_type_id: vehicle, regulation_version_id: regulation, code: "1.1", name: "Biaya Uji", category_type: "DIRECT_COST", is_input: true });
  const claim = await post("claims", { vehicle_type_id: vehicle, regulation_version_id: regulation, period_month: 2,
    period_year: 2030, operator_name: "Angkutan Uji", pic_name: "Staf Uji", pic_position: "Operator" });
  await start(["node_modules/next/dist/bin/next", "start", "web", "-H", "127.0.0.1", "-p", "14632"], origin + "/icon.svg", 200);
  const child = spawn("python3", ["tests/browser/ux.py"], {
    env: { PLATFORM_ORIGIN: origin, PLATFORM_SESSION: session, UX_USER: reader, UX_CLAIM: claim,
      PATH: process.env.PATH, HOME: process.env.HOME, EVIDENCE_DIR: process.env.EVIDENCE_DIR }, stdio: "inherit",
  });
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
} finally {
  for (const child of services.reverse()) {
    if (child.exitCode !== null || child.signalCode) continue;
    const done = once(child, "exit");
    child.kill();
    await done;
  }
  await db.end();
  if (created) await admin.query("DROP DATABASE " + name);
  await admin.end();
}
