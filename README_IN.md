# LumoPage

LumoPage adalah ekstensi browser Chromium untuk obrolan AI, alat halaman dan pilihan teks, serta
integrasi khusus situs.

[English](README.md) · [简体中文](README_ZH.md) · [日本語](README_JA.md) ·
[Indonesia](README_IN.md) · [Türkçe](README_TR.md)

LumoPage adalah produk independen. LumoPage tidak menyediakan jalur migrasi khusus atau jaminan
kompatibilitas untuk pengaturan, percakapan, kredensial, atau cadangan ChatGPTBox lama.

## Fitur

- Buka obrolan AI pada halaman dengan <kbd>Ctrl</kbd>+<kbd>B</kbd> atau
  <kbd>Cmd</kbd>+<kbd>B</kbd>.
- Gunakan alat pilihan teks dan menu konteks untuk terjemahan, ringkasan, penyuntingan tulisan,
  penjelasan kode, dan prompt khusus.
- Lanjutkan percakapan di panel independen dan panel samping Chromium.
- Konfigurasikan penyedia AI yang didukung, mode akun web, dan endpoint khusus yang kompatibel
  dengan OpenAI.
- Gunakan integrasi untuk mesin pencari serta situs seperti GitHub, GitLab, Reddit, StackOverflow,
  Zhihu, Bilibili, dan YouTube.
- Ringkas video Bilibili dan YouTube yang didukung. Transkripsi audio memerlukan konfirmasi untuk
  setiap tugas.
- Simpan atau salin isi percakapan, tampilkan kode dan notasi matematika, serta pilih bahasa yang
  diinginkan.

## Persyaratan

- Chrome atau Edge 125 atau yang lebih baru.
- Node.js 22 atau yang lebih baru untuk pengembangan dan build.

## Build dan instalasi

```bash
npm ci
npm run build
```

Muat `build/chromium/` sebagai ekstensi yang belum dikemas melalui `chrome://extensions` atau
`edge://extensions`. Build produksi juga membuat varian minimal di
`build/chromium-without-katex-and-tiktoken/`.

Kredensial penyedia dimasukkan melalui pengaturan ekstensi. Saat fitur AI digunakan, prompt atau
konten halaman/pilihan yang relevan dikirim ke penyedia yang dikonfigurasi. Tinjau ketentuan
penyedia sebelum menggunakan fitur tersebut.

## Pengembangan

```bash
npm run dev       # Build pengembangan dalam mode pantau
npm run pretty    # Format file sumber
npm run lint      # Jalankan ESLint
npm test          # Jalankan rangkaian pengujian Node
```

Lihat [AGENTS.md](AGENTS.md) untuk arsitektur, varian build, pengujian, persyaratan keamanan, dan
smoke test ekstensi manual.

## Kontribusi

Lihat [panduan kontribusi](.github/CONTRIBUTING.md) untuk cakupan perubahan, validasi, dan panduan
pelaporan masalah.

## Lisensi dan atribusi

LumoPage tersedia berdasarkan [Lisensi MIT](LICENSE). Atribusi pihak ketiga dicatat dalam
[THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
