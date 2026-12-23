# แปลงหลักเกณฑ์ สปสช. เป็นฐานความรู้ของ IRIS

ทำปีละครั้งเมื่อ สปสช. ออกหลักเกณฑ์ฉบับใหม่ ผลลัพธ์คือ `web/kb/criteria-<ปี>.json`
PDF ต้นฉบับห้าม commit และห้ามคัดลอกเข้า repo ส่วน PyMuPDF ไม่อยู่ใน `npm test` และไม่เพิ่ม dependency ของ npm

## ขั้นตอน

1. ติดตั้ง PyMuPDF ลงโฟลเดอร์ชั่วคราวนอก repo
   ```
   pip install --target <scratch>/pylib pymupdf
   ```
2. ดึงข้อความดิบทุกหน้า (ได้ `[{ "n": 1, "text": "..." }, …]`)
   ```
   python scripts/kb/extract_criteria.py "<path>/หลักเกณฑ์.pdf" <scratch>/raw.json --pylib <scratch>/pylib
   ```
3. ทำไฟล์สารบัญ `<scratch>/sections.json` ด้วยมือ
   ```
   { "id": "nhso-2569", "label": "หลักเกณฑ์การเบิกจ่าย สปสช. ปี 2569", "fy": 2569,
     "source": "<ชื่อไฟล์ PDF>", "skipped": [1, 2],
     "sections": [ { "id": "nhso-2569:pp-fpg", "title": "…", "pages": [84, 88], "keywords": ["FPG", "…"] } ] }
   ```
   - id ของเรื่องย่อยต้องขึ้นต้นด้วย `<id>:` และไม่ซ้ำ
   - `pages` คือ `[จากหน้า, ถึงหน้า]` ยาวไม่เกิน 8 หน้า
   - ทุกหน้าที่มีข้อความต้องอยู่ในเรื่องย่อยอย่างน้อยหนึ่งเรื่อง หรือระบุใน `skipped`
4. สร้างเอกสารและตรวจ (มีปัญหา = exit code 1 และไม่เขียนไฟล์)
   ```
   node scripts/kb/criteria.mjs <scratch>/raw.json <scratch>/sections.json web/kb/criteria-2569.json
   ```
   ขั้นนี้ซ่อมสระอำที่ฟอนต์แยกเป็นช่องว่าง ตัดท้ายสไลด์ แทนอีเมลด้วย `[อีเมล]` และตรวจเลข 13 หลัก
   ตัวเลขที่ติดกันตั้งแต่ 13 หลักขึ้นไป (เช่นในลิงก์ไฟล์) ถูกแทนด้วย `[ตัวเลขยาว]`
5. แก้ `web/kb/index.json` ให้ชี้เล่มใหม่ (id, label, ไฟล์)
6. รัน `npm test` (ไฟล์ใน `web/kb/` รวมกันต้องไม่เกิน 1.5 MB)
7. เปิด PR (ห้าม push ตรงเข้า main)
