import { html } from '../html.js';
import { fmtNum } from '../format.js';
import { AR_REGS, normRight } from './registers.js';

// A legacy register's MAPPING sheet lists every right of the hospital, but an OPD register must keep only its own
// (one right, one OPD register). The admin ticks the register's groups; rights another OPD register already has are
// dropped. `owners` is rightOwners(ar.mappings, reg) (normRight(name) -> register) or null when it could not be read.

const ownerOf = (owners, name, crRight) => {
  if (!owners) return null;
  const k = normRight(name);
  return k === normRight(crRight) ? null : owners.get(k) || null; // the register's own CR right may sit in several
};

// [{ group, count, owned: { [reg]: n } }] in the order the groups first appear in the file.
export function mappingGroups(rows, owners, crRight = '') {
  const byGroup = new Map();
  for (const r of rows || []) {
    const g = r.group ?? '';
    if (!byGroup.has(g)) byGroup.set(g, { group: g, count: 0, owned: {} });
    const e = byGroup.get(g);
    e.count++;
    const reg = ownerOf(owners, r.right_name, crRight);
    if (reg) e.owned[reg] = (e.owned[reg] || 0) + 1;
  }
  return [...byGroup.values()];
}

// The rows of the ticked groups, less the rights another OPD register already has (listed in `dropped`).
export function pickMappingRows(rows, groups, owners, crRight = '') {
  const out = { rows: [], dropped: [] };
  for (const r of rows || []) {
    if (!groups.has(r.group ?? '')) continue;
    const reg = ownerOf(owners, r.right_name, crRight);
    if (reg) out.dropped.push({ right_name: r.right_name, reg });
    else out.rows.push(r);
  }
  return out;
}

const ownedText = (owned) => Object.entries(owned).map(([reg, n]) => ` · อยู่ในทะเบียน ${AR_REGS[reg] ? AR_REGS[reg].short : reg} แล้ว ${fmtNum(n)}`).join('');

// The group chooser shown under the MAPPING buttons; nothing is ticked, the admin chooses.
export function mappingGroupsHtml(groups) {
  return html`<p><strong>เลือกกลุ่มสิทธิของทะเบียนนี้</strong></p>
    <p class="muted">ไฟล์ทะเบียนเดิมมีสิทธิของทุกกลุ่มในโรงพยาบาล ติ๊กเฉพาะกลุ่มที่เป็นของทะเบียนนี้ สิทธิที่อยู่ในทะเบียน OPD อื่นแล้วจะถูกตัดออก</p>
    <div class="check-grid" role="group" aria-label="กลุ่มสิทธิในไฟล์">${groups.map((g) => html`<label class="ar-check"><input type="checkbox" name="mp-g" value="${g.group}"> ${g.group || '(ไม่ระบุกลุ่ม)'} <span class="muted">(${fmtNum(g.count)} สิทธิ${ownedText(g.owned)})</span></label>`)}</div>
    <div class="filters"><button type="button" class="btn btn-primary" id="mp-apply">ใช้กลุ่มที่เลือก</button><button type="button" class="btn" id="mp-gcancel">ยกเลิก</button></div>`;
}
