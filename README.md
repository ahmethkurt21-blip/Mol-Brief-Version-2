# MolBrief PWA v2 — Bütünsel & Eleştirel Günlük MBG Makale Analizi

Moleküler Biyoloji ve Genetik alanında her gün hakemli bir makaleyi **yüzeysel kalmadan, başından sonuna bütünüyle kavrayarak** analiz etmen için tasarlanmış sunucusuz Progressive Web App (PWA) paketidir.

## v2'deki Ana Yenilikler

- **6 Kartlık Kapsamlı Bütünsel Analiz (Varsayılan):** 3 paragraflık bütünsel arka plan/hikâye özeti, yenilikçi fikir, model sistem ve adım adım deneysel akış, her tekniğin "neyi ölçer + neden seçildi" gerekçesi, moleküler mekanizma zinciri, sayısal bulgular, "iddia vs. kanıt" eleştirel analizi ve 5–6 etkileşimli kavram kartı.
- **Otomatik Tam Metin Çekimi (Europe PMC Full-Text XML):** Açık erişimli (PMCID bulunan) makalelerde yalnızca 250 kelimelik özet değil, doğrudan `Introduction / Methods / Results / Discussion` tam metni çekilerek analiz edilir.
- **Akıllı PDF Bölüm Örnekleme:** Okul erişimiyle indirdiğin uzun PDF makalelerde (40 sayfaya ve 45.000 karaktere kadar) kaynakça temizlenir; başlangıç (Abstract/Intro/Methods) ile bitiş (Results/Discussion) bölümleri birlikte korunur.
- **Kapsamlı / Hızlı Mod Seçeneği:** İstediğin gün **Kapsamlı (Bütünsel)**, yoğun günlerde **Hızlı (5 Dk)** modunu seçebilirsin.

## 2 Dakikada GitHub Pages Üzerinden Kurulum

1. Bu ZIP dosyasını dışarı çıkar.
2. GitHub'da `molbrief` adında yeni bir depo oluştur ve çıkarılan dosyaların tamamını (`index.html`, `styles.css`, `app.js`, `manifest.json`, `sw.js`, `.nojekyll` ve `icons` klasörü) yükle (**Add file → Upload files → Commit changes**).
3. **Settings → Pages** bölümünde **Branch** olarak `main` ve `/ (root)` seçip **Save** de.
4. Oluşan `https://kullaniciadin.github.io/molbrief/` adresini tabletinin tarayıcısında açıp **"Uygulamayı yükle / Ana ekrana ekle"** seçeneğine dokun.
5. Uygulamadaki **Ayarlar** sekmesine [Google AI Studio](https://aistudio.google.com/apikey) üzerinden aldığın ücretsiz Gemini API anahtarını ve okul kütüphane (VETİS/proxy) adresini kaydet.
