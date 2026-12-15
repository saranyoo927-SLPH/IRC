// 100% synthetic TLM upstream payload (fake names, fake 13-digit IDs).
export default {
  data: [
    { id: 1, cid: '1103700000011', name: 'นาย ทดสอบ หนึ่ง', date: '05/10/2026', claim: 500, paid: 500, groupL: 'A' },
    { id: 2, cid: '1103700000011', name: 'นาย ทดสอบ หนึ่ง', date: '20/10/2026', claim: 300, paid: '#N/A', groupL: 'A' },
    { id: 3, cid: '1103700000029', name: 'นาง ทดสอบ สอง', date: '02/11/2026', claim: 400, paid: 0, groupL: 'B', remark: 'C438' },
    { id: 4, cid: '1.10370000003E+12', name: 'นางสาว ทดสอบ สาม', date: '2026-11-15', claim: 200, paid: 150, groupL: 'B' },
    { id: 5, cid: '1103700000048', name: 'นาย ทดสอบ สี่', date: '15/09/2026', claim: 1000, paid: 1000, groupL: 'A' },
    { id: 6, cid: '1103700000056', name: 'นาย ทดสอบ ห้า', date: '01/12/2026', claim: 100, paid: '', groupL: '' },
    { id: 'id', cid: 'CID', name: 'ชื่อ - นามสกุล', date: 'date', claim: 'ขอเบิก', paid: 'ชดเชย', status: 'สถานะ', remark: 'หมายเหตุ', item: 'รายการ' },
    {},
    { id: 7, cid: '1103700000064', name: 'นาย <b>x</b> ทดสอบ', date: '03/12/2026', claim: 50, paid: 50, remark: '<img src=x onerror=alert(1)>', groupL: 'A' },
  ],
  statement: [
    { cid: '1103700000011', hn: '000111', date: '05/10/2026', item: 'Telemed visit' },
    { cid: '1103700000029', hn: '000222', date: '02/11/2026' },
    { cid: '1103700000056', hn: '000555', date: '30/11/2026' },
  ],
};
