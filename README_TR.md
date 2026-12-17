# LumoPage

LumoPage; yapay zekâ sohbeti, sayfa ve seçim araçları ile siteye özel entegrasyonlar sunan bir
Chromium tarayıcı uzantısıdır.

[English](README.md) · [简体中文](README_ZH.md) · [日本語](README_JA.md) ·
[Indonesia](README_IN.md) · [Türkçe](README_TR.md)

LumoPage bağımsız bir üründür. Eski ChatGPTBox ayarları, konuşmaları, kimlik bilgileri veya
yedekleri için özel bir taşıma yolu ya da uyumluluk garantisi sunmaz.

## Özellikler

- <kbd>Ctrl</kbd>+<kbd>B</kbd> veya <kbd>Cmd</kbd>+<kbd>B</kbd> ile sayfada yapay zekâ sohbetini
  açın.
- Seçim ve bağlam menüsü araçlarıyla çeviri, özetleme, metin düzenleme, kod açıklama ve özel istem
  görevlerini gerçekleştirin.
- Bağımsız panelde ve Chromium yan panelinde konuşmalara devam edin.
- Desteklenen yapay zekâ sağlayıcılarını, web hesabı modlarını ve OpenAI uyumlu özel uç noktaları
  yapılandırın.
- Arama motorları ile GitHub, GitLab, Reddit, StackOverflow, Zhihu, Bilibili ve YouTube gibi
  siteler için entegrasyonları kullanın.
- Desteklenen Bilibili ve YouTube videolarını özetleyin. Ses transkripsiyonu her görev için onay
  gerektirir.
- Konuşma içeriğini kaydedin veya kopyalayın, kod ve matematiksel gösterimleri görüntüleyin ve
  tercih ettiğiniz dili seçin.

## Gereksinimler

- Chrome veya Edge 125 ya da daha yeni bir sürüm.
- Geliştirme ve derleme için Node.js 22 ya da daha yeni bir sürüm.

## Derleme ve kurulum

```bash
npm ci
npm run build
```

`chrome://extensions` veya `edge://extensions` üzerinden `build/chromium/` klasörünü paketlenmemiş
uzantı olarak yükleyin. Üretim derlemesi ayrıca `build/chromium-without-katex-and-tiktoken/`
altında minimal bir varyant oluşturur.

Sağlayıcı kimlik bilgileri uzantı ayarlarından girilir. Bir yapay zekâ özelliği çalıştırıldığında
ilgili istem veya sayfa/seçim içeriği yapılandırılan sağlayıcıya gönderilir. Bu özellikleri
kullanmadan önce sağlayıcının koşullarını inceleyin.

## Geliştirme

```bash
npm run dev       # İzleme modunda geliştirme derlemesi
npm run pretty    # Kaynak dosyaları biçimlendir
npm run lint      # ESLint çalıştır
npm test          # Node test paketini çalıştır
```

Mimari, derleme varyantları, testler, güvenlik gereksinimleri ve manuel uzantı duman testleri için
[AGENTS.md](AGENTS.md) dosyasına bakın.

## Katkı

Değişiklik kapsamı, doğrulama ve sorun bildirme yönergeleri için
[katkı rehberine](.github/CONTRIBUTING.md) bakın.

## Lisans ve atıflar

LumoPage, [MIT Lisansı](LICENSE) altında sunulur. Üçüncü taraf atıfları
[THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) dosyasında yer alır.
