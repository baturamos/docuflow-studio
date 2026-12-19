import type { Language } from '../types';

/**
 * Pure client-side PDF 1.4 generator for realistic multi-page sample documents
 * in Turkish (with full ğ, ü, ş, ı, İ, ö, ç support via WinAnsi + Differences + ToUnicode)
 * and Simplified Chinese (with full CJK support via Type0 CIDFont + UniGB-UCS2-H CMap).
 *
 * Produces real selectable vector PDF text streams so PDF.js `page.getTextContent()`
 * extracts every character accurately for Smart Inline Editing!
 */

const TURKISH_CUSTOM_MAP: Record<string, number> = {
  ğ: 0x80,
  Ğ: 0x81,
  ş: 0x82,
  Ş: 0x83,
  ı: 0x84,
  İ: 0x85,
  '₺': 0x86,
};

function encodeTurkishHex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch in TURKISH_CUSTOM_MAP) {
      hex += TURKISH_CUSTOM_MAP[ch].toString(16).padStart(2, '0').toUpperCase();
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0xff) {
      hex += code.toString(16).padStart(2, '0').toUpperCase();
    } else if (ch === '–' || ch === '—') {
      hex += '2D';
    } else if (ch === '•') {
      hex += '95';
    } else {
      hex += '3F'; // '?'
    }
  }
  return `<${hex}>`;
}

function encodeUtf16BeHex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    hex += code.toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

interface DrawCmd {
  rect: (x: number, yTop: number, w: number, h: number, hexColor: string) => void;
  line: (x1: number, yTop1: number, x2: number, yTop2: number, hexColor: string, width?: number) => void;
  text: (
    str: string,
    x: number,
    yTop: number,
    size: number,
    opts?: { bold?: boolean; color?: string }
  ) => void;
  toStream: () => string;
}

function hexToPdfRgb(hex: string): string {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

function createPageBuilder(pageHeight: number, lang: Language): DrawCmd {
  const ops: string[] = [];

  return {
    rect(x, yTop, w, h, hexColor) {
      const yBottom = pageHeight - yTop - h;
      ops.push(`q ${hexToPdfRgb(hexColor)} rg ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
    },
    line(x1, yTop1, x2, yTop2, hexColor, width = 0.75) {
      const y1 = pageHeight - yTop1;
      const y2 = pageHeight - yTop2;
      ops.push(
        `q ${hexToPdfRgb(hexColor)} RG ${width.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`
      );
    },
    text(str, x, yTop, size, opts = {}) {
      const fontKey = opts.bold ? '/F2' : '/F1';
      const color = opts.color ?? '#1e293b';
      const baselineY = pageHeight - yTop - size * 0.82;
      const encoded = lang === 'zh' ? encodeUtf16BeHex(str) : encodeTurkishHex(str);
      ops.push(
        `BT ${fontKey} ${size.toFixed(1)} Tf ${hexToPdfRgb(color)} rg 1 0 0 1 ${x.toFixed(2)} ${baselineY.toFixed(2)} Tm ${encoded} Tj ET`
      );
    },
    toStream() {
      return ops.join('\n');
    },
  };
}

function buildTurkishToUnicodeCMap(): string {
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    '10 beginbfchar',
    '<80> <011F>',
    '<81> <011E>',
    '<82> <015F>',
    '<83> <015E>',
    '<84> <0131>',
    '<85> <0130>',
    '<86> <20BA>',
    '<95> <2022>',
    '<C7> <00C7>',
    '<E7> <00E7>',
    'endbfchar',
    '4 beginbfchar',
    '<D6> <00D6>',
    '<F6> <00F6>',
    '<DC> <00DC>',
    '<FC> <00FC>',
    'endbfchar',
    '1 beginbfrange',
    '<20> <7E> <0020>',
    'endbfrange',
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}

function buildTurkishPages(pageHeight: number): string[] {
  // Page 1: Corporate Proposal / Quotation
  const p1 = createPageBuilder(pageHeight, 'tr');

  // Header Banner
  p1.rect(0, 0, 595.28, 108, '#1e3a8a');
  p1.rect(0, 108, 595.28, 4, '#38bdf8');
  p1.text('ANADOLU TEKNOLOJİ ÇÖZÜMLERİ A.Ş.', 42, 28, 18, { bold: true, color: '#ffffff' });
  p1.text('Kurumsal Yazılım, Bulut Mimarisi ve Dijital Dönüşüm Danışmanlığı', 42, 54, 10, { color: '#cbd5e1' });
  p1.text('PROFORMA TEKLİF', 415, 30, 15, { bold: true, color: '#38bdf8' });
  p1.text('Belge No: DOC-2026-849201', 415, 54, 9.5, { color: '#e2e8f0' });
  p1.text('Tarih: 19.12.2026', 415, 70, 9.5, { color: '#e2e8f0' });

  // Info Cards
  p1.rect(42, 132, 245, 86, '#f8fafc');
  p1.text('MÜŞTERİ BİLGİLERİ', 54, 142, 9, { bold: true, color: '#1e3a8a' });
  p1.text('Yıldız Lojistik ve Ticaret Ltd. Şti.', 54, 160, 11, { bold: true, color: '#0f172a' });
  p1.text('Yetkili: Mehmet Öztürk (BT Direktörü)', 54, 178, 9.5, { color: '#334155' });
  p1.text('Adres: Maslak Mah. Büyükdere Cad. No:142 İstanbul', 54, 194, 9, { color: '#475569' });

  p1.rect(308, 132, 245, 86, '#f8fafc');
  p1.text('TEKLİF ÖZETİ', 320, 142, 9, { bold: true, color: '#1e3a8a' });
  p1.text('Proje: Yeni Nesil Belge Otomasyon Platformu', 320, 160, 10, { bold: true, color: '#0f172a' });
  p1.text('Geçerlilik Süresi: 30 İş Günü', 320, 178, 9.5, { color: '#334155' });
  p1.text('Ödeme Koşulu: %40 Peşin, %60 Teslimatta', 320, 194, 9, { color: '#475569' });

  // Table Header
  p1.rect(42, 244, 511, 28, '#e2e8f0');
  p1.text('Hizmet / Ürün Açıklaması', 52, 253, 9.5, { bold: true, color: '#0f172a' });
  p1.text('Miktar', 330, 253, 9.5, { bold: true, color: '#0f172a' });
  p1.text('Birim Fiyat', 392, 253, 9.5, { bold: true, color: '#0f172a' });
  p1.text('Tutar', 485, 253, 9.5, { bold: true, color: '#0f172a' });

  const rows = [
    ['Akıllı PDF İşleme ve Şablon Motoru Lisansı', '1 Adet', '85.000 TL', '85.000 TL'],
    ['Türkçe ve Çince Çoklu Dil Altyapı Entegrasyonu', '1 Paket', '32.500 TL', '32.500 TL'],
    ['Güvenlik Denetimi ve Yerel Çalışma Optimizasyonu', '40 Saat', '1.250 TL', '50.000 TL'],
    ['Kurumsal Kullanıcı Eğitimi ve Teknik Dokümantasyon', '2 Gün', '12.000 TL', '24.000 TL'],
  ];

  rows.forEach((row, idx) => {
    const rowY = 272 + idx * 34;
    if (idx % 2 === 1) {
      p1.rect(42, rowY, 511, 34, '#f8fafc');
    }
    p1.text(row[0], 52, rowY + 11, 9.5, { color: '#1e293b' });
    p1.text(row[1], 330, rowY + 11, 9.5, { color: '#334155' });
    p1.text(row[2], 392, rowY + 11, 9.5, { color: '#334155' });
    p1.text(row[3], 485, rowY + 11, 9.5, { bold: true, color: '#0f172a' });
    p1.line(42, rowY + 34, 553, rowY + 34, '#e2e8f0', 0.6);
  });

  // Totals Box
  p1.rect(342, 430, 211, 94, '#f1f5f9');
  p1.text('Ara Toplam:', 356, 444, 10, { color: '#334155' });
  p1.text('191.500 TL', 475, 444, 10, { bold: true, color: '#0f172a' });
  p1.text('KDV (%20):', 356, 466, 10, { color: '#334155' });
  p1.text('38.300 TL', 475, 466, 10, { bold: true, color: '#0f172a' });
  p1.line(356, 488, 540, 488, '#94a3b8', 0.8);
  p1.text('GENEL TOPLAM:', 356, 498, 11, { bold: true, color: '#1e3a8a' });
  p1.text('229.800 TL', 468, 498, 11, { bold: true, color: '#1e3a8a' });

  // Notes section
  p1.text('ÖNEMLİ NOTLAR VE TESLİMAT ŞARTLARI', 42, 555, 10, { bold: true, color: '#1e3a8a' });
  p1.text('1. Tüm belge düzenleme ve PDF dışa aktarım işlemleri tamamen istemci tarafında çalışır.', 42, 576, 9.5, { color: '#334155' });
  p1.text('2. Türkçe özel karakterler (ğ, ü, ş, ı, İ, ö, ç) ve Çince metinler tam uyumludur.', 42, 594, 9.5, { color: '#334155' });
  p1.text('3. Bu örnek belgede herhangi bir metne tıklayarak doğrudan düzenleme yapabilirsiniz.', 42, 612, 9.5, { color: '#334155' });

  // Signature area
  p1.line(42, 735, 220, 735, '#94a3b8', 0.7);
  p1.text('Hazırlayan: Ayşe Demir', 42, 742, 9.5, { bold: true, color: '#0f172a' });
  p1.text('Satış ve Çözüm Mühendisi', 42, 758, 8.5, { color: '#64748b' });

  p1.line(375, 735, 553, 735, '#94a3b8', 0.7);
  p1.text('Müşteri Onayı: Mehmet Öztürk', 375, 742, 9.5, { bold: true, color: '#0f172a' });
  p1.text('İmza ve Kaşe', 375, 758, 8.5, { color: '#64748b' });

  // Footer
  p1.line(42, 798, 553, 798, '#e2e8f0', 0.6);
  p1.text('Anadolu Teknoloji Çözümleri A.Ş. | www.anadoluteknoloji.com.tr | Sayfa 1 / 2', 42, 808, 8.5, { color: '#64748b' });

  // Page 2: Technical Summary Report
  const p2 = createPageBuilder(pageHeight, 'tr');

  p2.rect(0, 0, 595.28, 82, '#0f172a');
  p2.text('TEKNİK DEĞERLENDİRME VE UYGULAMA RAPORU', 42, 24, 15, { bold: true, color: '#ffffff' });
  p2.text('Rapor Kodu: RPT-2026-441092  |  Sürüm: 2.1  |  Gizlilik: Kurum İçi', 42, 50, 9.5, { color: '#94a3b8' });

  p2.text('1. Yönetici Özeti', 42, 110, 13, { bold: true, color: '#1e3a8a' });
  p2.text('Bu teknik rapor, DocuFlow Studio platformunun kurumsal belge iş akışlarına entegrasyonunu,', 42, 134, 10, { color: '#334155' });
  p2.text('performans ölçümlerini ve çok dilli PDF üretim kalitesini özetlemektedir.', 42, 150, 10, { color: '#334155' });

  // KPI cards
  p2.rect(42, 182, 158, 72, '#eff6ff');
  p2.text('İŞLEM HIZI', 56, 194, 8.5, { bold: true, color: '#1d4ed8' });
  p2.text('2.5x Yüksek DPI', 56, 214, 14, { bold: true, color: '#0f172a' });
  p2.text('Anlık tarayıcı render', 56, 236, 8.5, { color: '#475569' });

  p2.rect(218, 182, 158, 72, '#ecfdf5');
  p2.text('VERİ GİZLİLİĞİ', 232, 194, 8.5, { bold: true, color: '#047857' });
  p2.text('%100 Yerel', 232, 214, 14, { bold: true, color: '#0f172a' });
  p2.text('Sunucuya veri çıkışı yok', 232, 236, 8.5, { color: '#475569' });

  p2.rect(394, 182, 158, 72, '#fef3c7');
  p2.text('DİL DESTEĞİ', 408, 194, 8.5, { bold: true, color: '#b45309' });
  p2.text('TR + 简体中文', 408, 214, 14, { bold: true, color: '#0f172a' });
  p2.text('Çift dil tam uyumluluk', 408, 236, 8.5, { color: '#475569' });

  p2.text('2. Teslimat Takvimi ve Aşamalar', 42, 286, 13, { bold: true, color: '#1e3a8a' });
  p2.text('• Aşama 1 (Hafta 1): PDF analiz motoru ve otomatik arka plan maskeleme kurulumu', 50, 312, 10, { color: '#1e293b' });
  p2.text('• Aşama 2 (Hafta 2): Şablon stüdyosu ve kurumsal kimlik renklerinin tanımlanması', 50, 334, 10, { color: '#1e293b' });
  p2.text('• Aşama 3 (Hafta 3): Türkçe ve Çince belge çıktılarının kalite doğrulama testleri', 50, 356, 10, { color: '#1e293b' });

  p2.text('3. Onay ve Sonuç', 42, 405, 13, { bold: true, color: '#1e3a8a' });
  p2.text('Sistem tüm güvenlik ve performans kriterlerini karşılamış olup canlı kullanıma hazırdır.', 42, 430, 10, { color: '#334155' });
  p2.text('Not: Sayfada boş bir alana çift tıklayarak yeni serbest metin bloğu ekleyebilirsiniz.', 42, 452, 9.5, { color: '#475569' });

  p2.line(42, 798, 553, 798, '#e2e8f0', 0.6);
  p2.text('Anadolu Teknoloji Çözümleri A.Ş. | Teknik Rapor Eki | Sayfa 2 / 2', 42, 808, 8.5, { color: '#64748b' });

  return [p1.toStream(), p2.toStream()];
}

function buildChinesePages(pageHeight: number): string[] {
  // Page 1: Commercial Quotation (报价单)
  const p1 = createPageBuilder(pageHeight, 'zh');

  p1.rect(0, 0, 595.28, 108, '#1e3a8a');
  p1.rect(0, 108, 595.28, 4, '#38bdf8');
  p1.text('华智云数科技有限公司', 42, 26, 20, { bold: true, color: '#ffffff' });
  p1.text('企业级智能文档处理与数字化转型解决方案提供商', 42, 56, 10.5, { color: '#cbd5e1' });
  p1.text('商业报价单', 430, 28, 16, { bold: true, color: '#38bdf8' });
  p1.text('文档编号：DOC-2026-849201', 402, 54, 9.5, { color: '#e2e8f0' });
  p1.text('签发日期：2026年12月19日', 402, 72, 9.5, { color: '#e2e8f0' });

  // Info Cards
  p1.rect(42, 132, 245, 88, '#f8fafc');
  p1.text('客户信息', 54, 142, 9.5, { bold: true, color: '#1e3a8a' });
  p1.text('星辰国际贸易有限公司', 54, 162, 11.5, { bold: true, color: '#0f172a' });
  p1.text('联系人：陈明远（信息技术总监）', 54, 182, 9.5, { color: '#334155' });
  p1.text('地址：上海市浦东新区陆家嘴环路1088号', 54, 198, 9, { color: '#475569' });

  p1.rect(308, 132, 245, 88, '#f8fafc');
  p1.text('报价概览', 320, 142, 9.5, { bold: true, color: '#1e3a8a' });
  p1.text('项目：智能 PDF 编辑与模板自动化系统', 320, 162, 10.5, { bold: true, color: '#0f172a' });
  p1.text('报价有效期：30 个工作日', 320, 182, 9.5, { color: '#334155' });
  p1.text('付款方式：签约付40%，验收付60%', 320, 198, 9, { color: '#475569' });

  // Table Header
  p1.rect(42, 244, 511, 28, '#e2e8f0');
  p1.text('服务与产品明细', 52, 253, 10, { bold: true, color: '#0f172a' });
  p1.text('数量', 330, 253, 10, { bold: true, color: '#0f172a' });
  p1.text('单价 (RMB)', 390, 253, 10, { bold: true, color: '#0f172a' });
  p1.text('小计 (RMB)', 478, 253, 10, { bold: true, color: '#0f172a' });

  const rows = [
    ['智能 PDF 原地编辑与排版引擎授权', '1 套', '38,000', '38,000'],
    ['中土双语（简体中文 / 土耳其语）国际化适配', '1 项', '15,000', '15,000'],
    ['纯客户端本地安全处理与性能优化', '40 小时', '600', '24,000'],
    ['企业团队培训及专属技术文档交付', '2 天', '5,500', '11,000'],
  ];

  rows.forEach((row, idx) => {
    const rowY = 272 + idx * 34;
    if (idx % 2 === 1) {
      p1.rect(42, rowY, 511, 34, '#f8fafc');
    }
    p1.text(row[0], 52, rowY + 11, 9.5, { color: '#1e293b' });
    p1.text(row[1], 330, rowY + 11, 9.5, { color: '#334155' });
    p1.text(row[2], 396, rowY + 11, 9.5, { color: '#334155' });
    p1.text(row[3], 486, rowY + 11, 9.5, { bold: true, color: '#0f172a' });
    p1.line(42, rowY + 34, 553, rowY + 34, '#e2e8f0', 0.6);
  });

  // Totals Box
  p1.rect(342, 430, 211, 96, '#f1f5f9');
  p1.text('不含税合计：', 356, 444, 10, { color: '#334155' });
  p1.text('RMB 88,000', 462, 444, 10, { bold: true, color: '#0f172a' });
  p1.text('增值税 (6%)：', 356, 466, 10, { color: '#334155' });
  p1.text('RMB 5,280', 468, 466, 10, { bold: true, color: '#0f172a' });
  p1.line(356, 488, 540, 488, '#94a3b8', 0.8);
  p1.text('含税总金额：', 356, 498, 11, { bold: true, color: '#1e3a8a' });
  p1.text('RMB 93,280', 458, 498, 11, { bold: true, color: '#1e3a8a' });

  // Notes
  p1.text('重要说明与交付条款', 42, 555, 10.5, { bold: true, color: '#1e3a8a' });
  p1.text('1. 本系统 100% 在浏览器客户端本地运行，绝不上传任何敏感商业文档。', 42, 578, 9.5, { color: '#334155' });
  p1.text('2. 完整支持中文（CJK）与土耳其语文档解析、自动背景采样遮罩与高清导出。', 42, 598, 9.5, { color: '#334155' });
  p1.text('3. 提示：直接点击本示例 PDF 上的任意文字即可进行原地修改和样式调整。', 42, 618, 9.5, { color: '#334155' });

  // Signatures
  p1.line(42, 735, 220, 735, '#94a3b8', 0.7);
  p1.text('制单人：林思雨', 42, 742, 9.5, { bold: true, color: '#0f172a' });
  p1.text('解决方案架构师', 42, 758, 8.5, { color: '#64748b' });

  p1.line(375, 735, 553, 735, '#94a3b8', 0.7);
  p1.text('客户确认：陈明远', 375, 742, 9.5, { bold: true, color: '#0f172a' });
  p1.text('签字并加盖公章', 375, 758, 8.5, { color: '#64748b' });

  p1.line(42, 798, 553, 798, '#e2e8f0', 0.6);
  p1.text('华智云数科技有限公司 | www.huazhicloud.cn | 第 1 / 2 页', 42, 808, 8.5, { color: '#64748b' });

  // Page 2: Technical Delivery Report (技术交付报告)
  const p2 = createPageBuilder(pageHeight, 'zh');

  p2.rect(0, 0, 595.28, 82, '#0f172a');
  p2.text('项目技术评估与交付报告', 42, 22, 16, { bold: true, color: '#ffffff' });
  p2.text('报告文号：RPT-2026-441092  |  版本：V2.1  |  密级：内部资料', 42, 50, 9.5, { color: '#94a3b8' });

  p2.text('一、核心摘要', 42, 110, 13, { bold: true, color: '#1e3a8a' });
  p2.text('本报告总结了 DocuFlow Studio 智能文档工作台在企业级多语言 PDF 编辑与', 42, 136, 10, { color: '#334155' });
  p2.text('标准化模板批量生成场景下的实测性能与安全合规指标。', 42, 154, 10, { color: '#334155' });

  p2.rect(42, 186, 158, 72, '#eff6ff');
  p2.text('渲染精度', 56, 198, 9, { bold: true, color: '#1d4ed8' });
  p2.text('2.5x 超清', 56, 218, 14, { bold: true, color: '#0f172a' });
  p2.text('高分辨率画布渲染', 56, 240, 8.5, { color: '#475569' });

  p2.rect(218, 186, 158, 72, '#ecfdf5');
  p2.text('隐私安全', 232, 198, 9, { bold: true, color: '#047857' });
  p2.text('100% 本地', 232, 218, 14, { bold: true, color: '#0f172a' });
  p2.text('零云端文件传输', 232, 240, 8.5, { color: '#475569' });

  p2.rect(394, 186, 158, 72, '#fef3c7');
  p2.text('语言支持', 408, 198, 9, { bold: true, color: '#b45309' });
  p2.text('中文 + TR', 408, 218, 14, { bold: true, color: '#0f172a' });
  p2.text('双语无缝切换', 408, 240, 8.5, { color: '#475569' });

  p2.text('二、实施里程碑计划', 42, 290, 13, { bold: true, color: '#1e3a8a' });
  p2.text('1. 第一阶段（第1周）：部署 PDF 智能解析、字体匹配与自动背景遮罩模块', 50, 318, 10, { color: '#1e293b' });
  p2.text('2. 第二阶段（第2周）：配置报价单、荣誉证书及正式报告三大 A4 模板', 50, 340, 10, { color: '#1e293b' });
  p2.text('3. 第三阶段（第3周）：完成中土双语 PDF 高清导出与验收签核', 50, 362, 10, { color: '#1e293b' });

  p2.text('三、结论与建议', 42, 410, 13, { bold: true, color: '#1e3a8a' });
  p2.text('系统各项测试均已通过，建议立即投入生产环境使用。', 42, 436, 10, { color: '#334155' });
  p2.text('提示：在页面空白处双击鼠标，即可随时新增可自由拖拽的文本块。', 42, 458, 9.5, { color: '#475569' });

  p2.line(42, 798, 553, 798, '#e2e8f0', 0.6);
  p2.text('华智云数科技有限公司 | 技术评估报告附页 | 第 2 / 2 页', 42, 808, 8.5, { color: '#64748b' });

  return [p1.toStream(), p2.toStream()];
}

/**
 * Generates a raw PDF binary ArrayBuffer for the requested language.
 */
export function generateSamplePdf(lang: Language): { buffer: ArrayBuffer; fileName: string } {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const pageStreams = lang === 'zh' ? buildChinesePages(pageHeight) : buildTurkishPages(pageHeight);

  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length; // 1-based PDF object number
  };

  // Reserve obj 1 (Catalog) and obj 2 (Pages)
  addObj('');
  addObj('');

  let f1Obj: number;
  let f2Obj: number;

  if (lang === 'zh') {
    const cidReg = addObj(
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light ' +
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ' +
        '/FontDescriptor << /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [-250 -250 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 750 /StemV 80 >> ' +
        '/DW 1000 /W [ 1 95 500 ] >>'
    );
    const cidBold = addObj(
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light,Bold ' +
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ' +
        '/FontDescriptor << /Type /FontDescriptor /FontName /STSong-Light,Bold /Flags 4 /FontBBox [-250 -250 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 750 /StemV 120 >> ' +
        '/DW 1000 /W [ 1 95 500 ] >>'
    );
    f1Obj = addObj(
      `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [${cidReg} 0 R] >>`
    );
    f2Obj = addObj(
      `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light,Bold /Encoding /UniGB-UCS2-H /DescendantFonts [${cidBold} 0 R] >>`
    );
  } else {
    const toUnicodeStr = buildTurkishToUnicodeCMap();
    const toUnicodeObj = addObj(
      `<< /Length ${toUnicodeStr.length} >>\nstream\n${toUnicodeStr}\nendstream`
    );
    const encObj = addObj(
      '<< /Type /Encoding /BaseEncoding /WinAnsiEncoding ' +
        '/Differences [ 128 /gbreve /Gbreve /scedilla /Scedilla /dotlessi /Idotaccent /uni20BA ] >>'
    );
    f1Obj = addObj(
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding ${encObj} 0 R /ToUnicode ${toUnicodeObj} 0 R >>`
    );
    f2Obj = addObj(
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding ${encObj} 0 R /ToUnicode ${toUnicodeObj} 0 R >>`
    );
  }

  const pageObjNums: number[] = [];

  for (const stream of pageStreams) {
    const contentObj = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageObj = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F1 ${f1Obj} 0 R /F2 ${f2Obj} 0 R >> >> ` +
        `/Contents ${contentObj} 0 R >>`
    );
    pageObjNums.push(pageObj);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`;

  // Assemble PDF binary string with accurate byte xref offsets
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }

  return {
    buffer: bytes.buffer,
    fileName:
      lang === 'zh'
        ? 'DocuFlow_示例报价单与技术报告_ZH.pdf'
        : 'DocuFlow_Ornek_Teklif_ve_Rapor_TR.pdf',
  };
}
