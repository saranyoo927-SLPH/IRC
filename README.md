# Intelligence Revenue Center (IRC)

ศูนย์รวมข้อมูลรายได้และการเบิกจ่ายของ รพ.เสลภูมิ ประกอบด้วยหลังบ้าน Google Apps Script ("IRC Hub")
ที่มีล็อกอิน บทบาท การปิดข้อมูลส่วนบุคคล และประวัติการใช้งาน
กับหน้าเว็บ static (ES modules ไม่มี build step) ที่เผยแพร่บน GitHub Pages

- แบบสเปก: [docs/specs/2026-12-15-irc-phase1-design.md](docs/specs/2026-12-15-irc-phase1-design.md)
- คู่มือติดตั้งและเผยแพร่: [docs/setup/](docs/setup/)
- ทดสอบ: `npm test` (Node 22 ขึ้นไป, ไม่มี dependencies)
- ห้าม commit ไฟล์ `.xlsx`, โฟลเดอร์ `data-private/` และโฟลเดอร์ระบบเดิม
