# Intelligent Revenue Insight System (IRIS)

ศูนย์รวมข้อมูลรายได้และการเบิกจ่ายของ รพ.เสลภูมิ (ชื่อเดิม Intelligence Revenue Center หรือ IRC ชื่อนี้ยังใช้ในโค้ด ชื่อไฟล์ Google Sheet และหลังบ้าน) ประกอบด้วยหลังบ้าน Google Apps Script ("IRC Hub")
ที่มีล็อกอิน บทบาท การปิดข้อมูลส่วนบุคคล และประวัติการใช้งาน
กับหน้าเว็บ static (ES modules ไม่มี build step) ที่เผยแพร่บน GitHub Pages

- แบบสเปก: [docs/specs/2026-12-15-irc-phase1-design.md](docs/specs/2026-12-15-irc-phase1-design.md)
- คู่มือติดตั้งและเผยแพร่: [docs/setup/](docs/setup/)
- คู่มือการใช้งานสำหรับผู้ใช้: เมนู "คู่มือการใช้งาน" ในแอป (`#/help`) ส่วนคู่มือใน docs/setup เป็นคู่มือติดตั้งสำหรับผู้ดูแลระบบ
- ทดสอบ: `npm test` (Node 22 ขึ้นไป, ไม่มี dependencies)
- ห้าม commit ไฟล์ `.xlsx`, โฟลเดอร์ `data-private/` และโฟลเดอร์ระบบเดิม

## เริ่มใช้งาน

ทำตามคู่มือตามลำดับ

1. [01 ติดตั้งหลังบ้าน](docs/setup/01-ติดตั้งหลังบ้าน.md)
2. [02 เผยแพร่หน้าเว็บ](docs/setup/02-เผยแพร่หน้าเว็บ.md)
3. [03 ปิดลิงก์ TLM เดิม](docs/setup/03-ปิดลิงก์-TLM-เดิม.md)
4. [04 เปิดใช้ Seamless For DMIS](docs/setup/04-DMIS.md)
5. [05 เปิดใช้ CHART และ AR](docs/setup/05-CHART-AR.md)
6. [06 เปิดใช้ INST (Smart Instruments)](docs/setup/06-INST.md)
7. [07 เปิดใช้ BILL (Claim Center และรายงาน AI)](docs/setup/07-BILL.md)
8. [08 เปิดใช้ FIN (แผนเงินบำรุงและ PlanFin)](docs/setup/08-FIN.md)
9. [09 เปิดใช้ FKPI (ตัวชี้วัดการเงิน TPS, Risk Score, Unit Cost)](docs/setup/09-FKPI.md)
10. [10 เปิดใช้ STRAT (KPI ยุทธศาสตร์ และแผนงบ/โครงการ)](docs/setup/10-STRAT.md)
11. [11 เปิดใช้ EXEC (ภาพรวมผู้บริหาร และ AI วิเคราะห์)](docs/setup/11-EXEC.md)
12. [12 ทะเบียนลูกหนี้ค่ารักษาพยาบาลใน IRC (IPD และ OPD ทุกสิทธิ)](docs/setup/12-AR-ทะเบียนลูกหนี้.md)
13. [13 เปิดใช้ IRIS ผู้ช่วยตอบคำถาม](docs/setup/13-IRIS-ผู้ช่วยตอบคำถาม.md)
14. [14 ระบบติดตาม CT Scan](docs/setup/14-CT.md)

## พัฒนาในเครื่อง

```
npm test
npm run dev
```

แล้วเปิด `http://127.0.0.1:5173` ข้อมูลตอนพัฒนาเป็นข้อมูลสมมติทั้งหมด
ผู้ใช้สำหรับทดลองมี `admin`, `exec`, `audit`, `claim` และ `viewer` ทุกคนใช้ PIN `123456`
ผู้ใช้เหล่านี้มีเฉพาะใน dev server ในเครื่องเท่านั้น ไม่มีในระบบจริง
ถ้าพอร์ต 5173 ถูกใช้อยู่ ให้เลือกพอร์ตอื่นด้วย `PORT=5174 npm run dev` (PowerShell ใช้ `$env:PORT=5174; npm run dev`) (ข้อมูล CHART, AR, INST และ BILL รวมถึง AI ตัวอย่างในเครื่องและผลของ IRIS เป็นข้อมูลสมมติทั้งหมด)
