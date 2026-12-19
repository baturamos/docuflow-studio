# DocuFlow Studio

Modern, hızlı ve **%100 istemci tarafında (client-side)** çalışan **Akıllı PDF Düzenleyici** ve **Belge Şablon Stüdyosu**.  
**Türkçe (TR)** ve **Basitleştirilmiş Çince (简体中文 / ZH)** dillerini tam olarak destekler.

## Özellikler

- **Mod 1 — PDF Akıllı Düzenleyici:**
  - Çok sayfalı yerel PDF yükleme (sürükle-bırak veya dosya seçici) ve aktif dile göre yerleşik 2 sayfalık **Örnek Teklif / Rapor PDF'i** üretici.
  - `pdfjs-dist` (`2.5x` yüksek çözünürlük, `cMapUrl` + `cMapPacked: true` CJK desteği) ile akıllı metin algılama ve aynı satırdaki yakın parçaları birleştirme.
  - Tıklanan yerde (`contenteditable`) doğrudan metin düzenleme, **otomatik arka plan renk örnekleme (`getImageData`) ve maskeleme**, otomatik font/kalınlık/renk eşleştirme.
  - Yüzen Araç Çubuğu: yazı tipi (TR + CJK), boyut (+/-), kalın/italik, metin/maske rengi, sürükleme ve ok tuşlarıyla ince konumlandırma, **Rastgele Belge No Üretici**, sıfırlama ve silme.
  - Boş alana çift tıklayarak serbest metin ekleme, `Ctrl+Z` / `Ctrl+Y` geçmiş, `%50–%200` zoom, sayfa geçişi ve Türkçe/Çince uyumlu yüksek çözünürlüklü PDF dışa aktarma.
- **Mod 2 — Belge Şablon Stüdyosu:**
  - 3 hazır A4 şablon: **Proforma Teklif (报价单)**, **Başarı Sertifikası (荣誉证书)** ve **Resmi Rapor (正式报告)**.
  - Canlı A4 önizleme üzerinde doğrudan tıklayarak düzenleme, tema rengi ve tipografi seçimi, otomatik belge numarası üretme ve tek tıkla A4 PDF indirme.

## Kurulum ve Çalıştırma

```bash
cd docuflow-studio
npm install
npm run dev
```

Üretim derlemesi için:

```bash
npm run build
npm run preview
```
