# Ultimate AI Studio

Google AI Studio'yu GitHub ile birleştiren hızlı Electron masaüstü uygulaması. macOS tarzı koyu arayüz, gömülü AI Studio paneli ve doğrudan GitHub REST API bağlantısı içerir.

## Özellikler

- **GitHub girişi:** Kişisel erişim jetonu (PAT) veya `GITHUB_TOKEN` ortam değişkeni. Jeton cihazda Electron `safeStorage` ile şifreli saklanır.
- **Proje yönetimi:** Bağlı tüm repoları listeleme, arama, filtreleme, detay görüntüleme, düzenleme (ad, açıklama, site, konular, görünürlük, arşiv), oluşturma ve silme.
- **AI Studio paneli:** `aistudio.google.com` gömülü `WebContentsView` içinde açılır. Google oturumu kalıcıdır. Build, Chat ve API Keys sekmeleri vardır.
- **AI Studio'ya aktarma:** Seçilen repo klonlanır ve ZIP dosyası hazırlanır. Repo bağlantısı panoya kopyalanır. AI Studio Build'de **+ (Add files)** menüsünden **Import from GitHub** varsa bağlantı yapıştırılır. Yoksa **Upload files** ile hazır ZIP yüklenir.
- **Mix ile klonlama:** Repo klonlanır. Dosyalar `MIX.md` ve pano içinde tek bağlama dönüştürülür. AI Studio'da yapıştırıp uygulama klonlanır.
- **İçe aktarılanlar:** Yerel klon kayıtları, klasörü açma ve kaydı silme.
- **Tek akış derleme:** GitHub Actions içinde Electron AppImage ve universal APK aynı işte derlenir ve GitHub Release sürümüne eklenir. Artifact kullanılmaz.

## Geliştirme

```bash
npm install
npm run lint
npm run build
npm start        # Electron uygulamasını açar (dist derlemesi gerekir)
npm run dev      # Vite geliştirme sunucusu (tarayıcı modu)
```

Electron geliştirme modu için:

```bash
VITE_DEV_SERVER_URL=http://127.0.0.1:5173 npm start
```

## Masaüstü paketi (macOS / Linux)

```bash
npm run dist:mac      # macOS DMG
npm run dist:linux    # Linux AppImage
```

## Android APK

Web arayüzü `dist/` klasöründen Android varlıklarına kopyalanır ve Gradle ile universal APK derlenir. Android sürümü tarayıcı modunda çalışır: GitHub API doğrudan çağrılır, AI Studio tarayıcıda açılır. Klonlama ve Mix masaüstü uygulamasında çalışır.

```bash
cp -r dist/* android/app/src/main/assets/
cd android && gradle assembleRelease
```

## Jeton kapsamları

| Kapsam | Kullanım |
| --- | --- |
| `repo` | Repoları listeleme, düzenleme, oluşturma, özel repo klonlama |
| `workflow` | İş akışı dosyalarını gönderme |
| `delete_repo` | Repo silme |

## İş akışı

`.github/workflows/build.yml` dosyası `main` dalına her gönderimde ve elle tetiklendiğinde çalışır. Tek iş içinde:

1. Web arayüzü derlenir.
2. Universal APK derlenir.
3. Electron AppImage derlenir.
4. İki dosya `v<package.json sürümü>` etiketli GitHub Release sürümüne eklenir (ör. `v1.0.0`).

Sürüm zaten varsa dosyalar o sürümde güncellenir. Artifact yüklenmez.
