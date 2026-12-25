# หั่นสบู่

เล่นได้ที่ https://nonthipat373.github.io/soap-cutting/

เม้าส์คือมีด กดค้างแล้วลาก

- **สับ:** กดบนก้อนสบู่แล้วลากลง รอยตัดตามมือ
- **ปาด:** เริ่มจากข้างก้อนแล้วลากผ่าน ส่วนที่ถูกตัดขาดจะร่วงเป็นชิ้น
- สับอยู่แล้วลากออกไปข้างก้อนโดยไม่ปล่อยเม้าส์ มีดจะเปลี่ยนเป็นปาด

## แก้โค้ด

```
npm install
npm run build    # src/ -> docs/index.html (เปิดไฟล์นี้ได้เลย)
npm run verify   # build + เทสต์ + ลองเล่นใน Chrome
```

GitHub Pages ใช้โฟลเดอร์ `docs/` ของ branch `main` ต้อง build ก่อน push ทุกครั้ง

ใช้ [three.js](https://threejs.org), [Rapier](https://rapier.rs) และ clipper-lib ลิขสิทธิ์ของแต่ละตัวอยู่ใน `docs/licenses.txt`
