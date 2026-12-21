<p align="center">
  <img src="assets/logo/rokbot-logo.svg" width="112" alt="RokBot" />
</p>

<h1 align="center">RokBot</h1>

<p align="center">
  Kendi sunucunuzda özel bir yapay zeka asistanı: verileriniz yerelde kalır, modelleri siz seçersiniz ve web, masaüstü veya telefonda kaldığınız yerden devam edebilirsiniz.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Noncommercial%201.0-f59e0b?style=flat-square" alt="Lisans: RokBot Ticari Olmayan Lisans 1.0" /></a>
  <a href="docs/clients.en.md"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android%20%7C%20Web-111827?style=flat-square" alt="Platformlar: macOS, Windows, Linux, iOS, Android, Web" /></a>
  <a href="#hızlı-başlangıç"><img src="https://img.shields.io/badge/Deploy-Docker%20Compose-0ea5e9?style=flat-square" alt="Dağıtım: Docker Compose" /></a>
  <a href="https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT"><img src="https://img.shields.io/badge/HarmonyOS%20NEXT-Community%20Beta-0a59f7?style=flat-square" alt="HarmonyOS NEXT: Topluluk İstemcisi (Beta)" /></a>
</p>

<p align="center">
  <a href="docs/media/rokbot-promo.mp4">
    <img src="docs/media/rokbot-promo-teaser.webp" width="800" alt="RokBot tanıtım fragmanı: akışlı sesli arama, görev kapsülü, çoklu kullanıcı izolasyonu, Instabox bulut bilgisayarı, çoklu Bot grup sohbeti, yerel Canvas ve 1.7.1 altı platform geçişi" />
  </a>
  <br />
  <sub><a href="docs/media/rokbot-promo.mp4">Tam tanıtım videosunu izleyin (93 saniye, Çince anlatım ve Çince/İngilizce altyazılı)</a></sub>
</p>

<!-- 用户可在 GitHub 网页编辑器中把 mp4 拖入此处，生成 user-attachments 链接后即可内嵌播放 -->

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <strong>Türkçe</strong> ·
  <a href="#hızlı-başlangıç">Hızlı Başlangıç</a> ·
  <a href="#i̇stemcileri-edinin">İstemcileri Edinin</a> ·
  <a href="#özellikler">Özellikler</a> ·
  <a href="#yeni-yönelimler--yol-haritası">Yol Haritası</a> ·
  <a href="#rokbot-yukarı-akıştan-nasıl-ayrılır">Yukarı Akış Karşılaştırması</a> ·
  <a href="#belgeler">Belgeler</a> ·
  <a href="https://rokbot.cosfoc.com">Web Sitesi ve Canlı Demolar</a> ·
  <a href="https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info">Topluluk</a>
</p>

## Hızlı Başlangıç

<img src="docs/images/icons/rocket.svg" width="22" height="22" alt="" /> RokBot iki parçadan oluşur: kendi makinenizde Docker ile çalışan ve Botlarınızın iş gördüğü Linux masaüstünü de içeren **Host** ile ona bağlanan **istemciler** (web, masaüstü, telefon). Aşağıdaki üç adım sizi sıfırdan ilk Botunuzla sohbete götürür; başka bir belgeye bakmanız gerekmez.

### Başlamadan önce

| Gerekenler | Notlar |
| --- | --- |
| Bir sunucu veya sürekli açık bir bilgisayar | Linux (amd64) veya macOS. ARM64 Linux ve Apple Silicon için önce aşağıdaki "ARM makineler" bölümünü okuyun |
| Docker | Docker Engine 26.0+ ve Compose v2.26+ |
| git ve Python 3.9+ | `host/deploy.py` dağıtım betiğini çalıştırmak için; macOS ile gelen python3 yeterlidir |
| Bir model hizmetinin API anahtarı | OpenAI Chat Completions, OpenAI Responses veya Anthropic Messages ile uyumlu herhangi bir hizmet |
| Node.js 22.12+ | Yalnızca web istemcisini oluşturan 3. adım için |

### Önerilen yapılandırma

Kişisel veya aile kullanımında tek Host ve tek Bot için **2 çekirdek 4 GB RAM** alt sınır, **4 çekirdek 8 GB RAM** ise önerilen yapılandırmadır. İki değer de 2C4G ve 4C8G iki sanal makinede sıfırdan dağıtıp tam özellik turunu çalıştırmaktan (eşleştirme, ek dosyalar, iki gerçek sohbet, iptal, yeniden başlatma sonrası geçmiş) ve bir üretim örneğinin yaklaşık bir haftalık ölçülen kullanımından gelir: Host tepe 0,9 GB, masaüstü 1,7 GB, iki imaj birlikte yaklaşık 13 GB. 2C2G üzerinde yapılan iki süreli deneme hiç tamamlanmadı.

| Kaynak | En az | Önerilen | Neden |
| --- | --- | --- | --- |
| CPU | 2 çekirdek | 4 çekirdek | Host ve masaüstü imajlarının ilk derlemesi en ağır adımdır |
| Bellek | 4 GB | 8 GB | Host için yaklaşık 0,9 GB, masaüstü için 1,7 GB; derlemeye ve sisteme de yer kalır |
| Disk | 20 GB boş | 40 GB boş | Yaklaşık 13 GB imaj, üstüne derleme önbelleği, birimler ve yedekler |

Kullanımı doğrudan belirleyen birkaç ayar `~/rokbot/.env` içinde durur; `python3 deploy.py init` bu dosyayı yazar:

| Değişken | Varsayılan | Ne zaman değiştirilir |
| --- | --- | --- |
| `ROKBOT_LISTEN_ADDRESS` | `127.0.0.1` | Başka cihazlar bağlanacaksa sunucunun yerel ağ adresini yazın; güvenlik duvarı arkasında `0.0.0.0` çalışır, ama Docker'ın açtığı portlar ufw'yi atlar |
| `ROKBOT_BOX_SHM_SIZE` | `1gb` | Botlar masaüstünde tarayıcı gibi ağır işler yaptığında artırın, aksi halde Chrome kolayca çöker |
| `ROKBOT_BOX_MEM_LIMIT` | `0` (sınırsız) | Makinede başka şeyler de çalışıyorsa masaüstüne üst sınır koyun, örneğin `4g` |
| `ROKBOT_REMOTE_BOX_DESKTOP` | `0` (kapalı) | Bot masaüstü varsayılan olarak kapalıdır: Botlar yalnızca terminal ve dosyaları kullanır, ekran araçları yoktur ve istemciler Bilgisayar girişini göstermez. Botların tarayıcı gibi grafik uygulamaları kullanması için `1` yapıp Host’u yeniden oluşturun |
| `ROKBOT_DESKTOP_IDLE_MINUTES` | `30` | Bilgisayarı kullanan her Bot kendi masaüstünü (:2, :3, ...) tutar. Görev çalıştırmayan ve izleyicisi olmayan masaüstü bu kadar dakika boşta kalınca park edilir (süreçler durur, Chrome oturumları kalır, bir sonraki bilgisayar kullanımında yeniden açılır); bellek sıkışınca `ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES` (`5`) dakika sonra. `ROKBOT_DESKTOP_IDLE_PARK=0` kapatır |
| `ROKBOT_PUBLIC_URL` | boş | İstemcilerin kullanacağı adres; `init --public-url` bunu yazar |
| `ROKBOT_WEB_PUBLIC_URL` | boş | Web istemcisinin kendi adresi. `ROKBOT_PUBLIC_URL` ile aynı olamaz ve `--public-url` bunu yazmaz. Web istemcisi HTTPS ters vekil (Tailscale Serve dahil) üzerinden açılıyorsa, tarayıcıdaki web istemcisi adresine ayarlayın (yol olmadan; `init --web-public-url` bunu yazar); aksi halde web girişi 403 "Use the web client sign-in page" hatasıyla reddedilir |
| `TZ` | `Asia/Singapore` | Kendi saat diliminizi yazın, örneğin `Asia/Shanghai` |

`ROKBOT_BOX_CPU_LIMIT` diye bir değişken yok; CPU sınırlamak için `host/release/compose.yaml` içindeki `box` servisine `cpus` ekleyin.

Kısacası: imkân varsa 4 çekirdek 8 GB ile başlayın; 2C4G bir makine de çalışır, yalnız üstüne başka istemci ve servis yığmayın.

### 1. Host'u dağıtın

```bash
git clone https://github.com/hongfaqiu/rokbot.git rokbot-src
cd rokbot-src/host
python3 deploy.py doctor     # Docker, Compose sürümü, mimari ve masaüstü uyumluluğunu denetle
python3 deploy.py init       # ~/rokbot/.env dosyasını yaz; varsayılan olarak yalnızca 127.0.0.1:18080 dinlenir
python3 deploy.py up         # Host'u ve yürütme masaüstünü derleyip başlat
python3 deploy.py setup-key  # sonraki adım için tek kullanımlık kurulum anahtarını göster
```

İlk `up`, özgün dosyaları resmî genel kaynaklarından indirir, sıkı biçimde doğrular ve imajları kendi makinenizde derler. Epeyce boş disk alanı ister ve sonraki güncellemelerden uzun sürer. Derleme bittikten sonra her şey yerelde çalışır; komut, yönetici konsolunun ve web istemcisinin adreslerini yazdırır.

Bu Host'a yerel ağdaki veya internetteki başka cihazlardan ulaşmak için `init` komutuna `--public-url <istemcilere girilecek adres>` ve gerekirse `--listen` ekleyin; bkz. [Dağıtım Kılavuzu](docs/deployment.en.md).

### 2. Yönetici parolasını belirleyin ve bir model ekleyin

1. `http://127.0.0.1:18080/admin` adresini açın, 1. adımdaki kurulum anahtarını girin ve bir yönetici parolası belirleyin (12–128 karakter).
2. **Models & clients → Models** sayfasına gidip bir model hizmeti ekleyin: API biçimini seçin, Base URL ile API anahtarını girin.
3. Model listesini alın, bir model profili oluşturun, bağlantıyı test edin ve bunu varsayılan rota yapın.

### 3. Web istemcisini açın ve sohbete başlayın

Web istemcisi en hızlı çalışır hâle gelen istemcidir ve kurulum paketini kendiniz bulmanız gerekmez. Depo köküne dönüp şunu çalıştırın:

```bash
cd ..    # host/ klasöründen depo köküne (rokbot-src) dön
node web/patchers/patch.mjs --upload http://127.0.0.1:18080
```

Araç, sabitlenmiş resmî yükleyiciyi indirip doğrular, ondan web istemcisi paketini oluşturur ve paketi Host'unuza kurar. Yönetici parolasını terminalde sorar; parolayı `ROKBOT_ADMIN_PASSWORD` ortam değişkenine de koyabilirsiniz.

Ardından yönetici konsoluna dönün, **Web client** sayfasını açın ve sağ üstteki **Open in this browser** düğmesine tıklayın. Bir Bot oluşturun ve sohbete başlayın.

### Sonraki adımlar

| Yapmak istediğiniz | Nasıl |
| --- | --- |
| Masaüstü veya telefon istemcisi kullanmak | [İstemcileri Edinin](#i̇stemcileri-edinin) bölümündeki gibi bir istemci oluşturup kurun, yönetici konsolunda **Computers & devices → Devices & pairing** altında 6 haneli eşleştirme kodu oluşturun, sonra istemciye Host adresini ve kodu girin |
| Web istemcisini başka bir cihazda kullanmak | Tarayıcıda `<Host adresi>/web/` adresini açın (Host'un kendisinde `http://127.0.0.1:18081/web/`) ve 6 haneli eşleştirme koduyla oturum açın |
| Tek Host'u birden fazla kişiyle paylaşmak | Yönetici **System → Users** altından hesap açar veya tek kullanımlık davet bağlantısı oluşturur; her üyenin Botları, anıları ve cihazları diğerlerinden izoledir; bkz. [çok kullanıcılı kılavuz](docs/multi-tenant.en.md) |
| Host'unuza dışarıdan ulaşmak | Yönetici konsolunda **Remote access** altında yerleşik Tailcat ağını açın veya Tailscale ya da HTTPS ters vekil kullanın; bkz. [SSS](docs/faq.en.md) |
| Güncellemek | `rokbot-src` içinde `git pull --ff-only`, ardından `host/` içinde `python3 deploy.py update` çalıştırın. Önce yeni sürümü derler, sonra verilerinizi yedekleyip geçiş yapar |
| Yedeklemek | `python3 deploy.py backup`; geri yükleme [işletim kılavuzunda](docs/AI-INSTALL.en.md) anlatılır |
| Durumu ve günlükleri görmek | `python3 deploy.py status` ve `python3 deploy.py logs` |
| Grok Bot'tan taşınmak | Botlarınızı, anılarınızı ve becerilerinizi [taşıma kılavuzuyla](docs/migrate-from-grokbot.md) (Çince) içe aktarın |
| Dağıtımı bir yapay zekâ asistanına bırakmak | [docs/AGENT_DEPLOY.en.md](docs/AGENT_DEPLOY.en.md) dosyasını Claude Code, Cursor, Codex veya başka bir kodlama asistanına verin |

<details>
<summary><strong>ARM makineler (Apple Silicon / ARM64 sunucular)</strong></summary>

Host arm64 üzerinde yerel olarak çalışır; yürütme masaüstü (`box`) ise yukarı akış Cursor resmî imajına (`public.ecr.aws/k0i0n2g5/cursorenvironments/universal`) dayanır ve yalnızca amd64'tür. Bu yüzden amd64 desteği hazır değilse yukarıdaki komutlar mimari denetiminde durur. İki yol vardır:

- **Aynı makinede öykünme (en kolayı, deneysel)**: Linux'ta `qemu-user-static binfmt-support` kurup `sudo update-binfmts --enable qemu-x86_64` çalıştırın; Apple Silicon'da Rosetta'yı etkinleştirin. Ardından `python3 deploy.py doctor` çalıştırın; `desktop` satırı `emulated-amd64` gösterdiğinde hazırsınız, sonra `init` ve `up`. Bu yol deneyseldir ve ağır masaüstü işlemleri belirgin biçimde yavaşlar.
- **Ayrı dağıtım (daha kararlı)**: ARM makinede yalnızca Host'u çalıştırın. `doctor` ve `init` komutlarına `--host-only` ekleyin (`python3 deploy.py --host-only doctor`, `python3 deploy.py --host-only init`), ardından `python3 deploy.py up` çalıştırın. Yürütme masaüstünü başka bir amd64 Linux makineye [`host/README.md`](host/README.md) içindeki yönergelerle kurun, sonra yönetici konsolunda düğümün adresini ve anahtarını girip etkinleştirin. Düğüm etkinleşene kadar sohbet çekirdeği başlamaz.

Tüm adımlar [docs/AI-INSTALL.en.md](docs/AI-INSTALL.en.md) ve [docs/faq.en.md](docs/faq.en.md) içindedir.

</details>

<details>
<summary><strong><code>deploy.py</code> yerine <code>rokbot</code> CLI kullanmak</strong></summary>

`rokbot`; dağıtımı, yönetici kurulumunu, ortam denetimlerini, güncelleme ve geri almayı ve yerel paketlemeyi tek komutta toplar. Yalnızca Node.js 20+ ister ve altta aynı `host/deploy.py` betiğini çağırır. npm üzerinde yayımlandığı için depoyu önce klonlamanız gerekmez:

```bash
npx rokbot doctor                  # Node, Docker, portlar, disk ve sertifikaları denetle
npx rokbot init --mode source      # sihirbaz: kaynak modu, yapılandırmayı yazar
npx rokbot up                      # Host'u ve yürütme masaüstünü başlat
npx rokbot admin                   # yönetici parolasını ilk kez ayarla
```

Düzenli kullanım için global kurup doğrudan `rokbot` yazabilirsiniz:

```bash
npm i -g rokbot
rokbot --version
```

Kaynak kodda kalmak isterseniz `bash scripts/install-cli.sh` çalıştırarak `rokbot` komutunu `~/.local/bin` içine bağlayabilirsiniz.

İmaj modu, kendi sağladığınız Host ve box imajlarını gerektirir (bu depo imaj yayımlamaz); kaynak modu gerektirmez. Diğer her şey için [CLI kılavuzuna](docs/cli.md) (Çince) bakın.

</details>

Diğer seçenekler, çevrimdışı kurulum ve ayrı dağıtım için: [Dağıtım Kılavuzu](docs/deployment.en.md) · [Yapay Zekâ Asistanı Dağıtım Kılavuzu](docs/AGENT_DEPLOY.en.md) · [İşletim ve Yedekleme](docs/AI-INSTALL.en.md).

## İstemcileri Edinin

<!-- clients:start -->
<img src="docs/images/icons/download.svg" width="22" height="22" alt="" /> Her istemci yalnızca kendi Host'unuza bağlanır. Bu depo yükleyici içermez ve dağıtmaz: her istemci, bu depodaki yama araçlarıyla resmî yükleyiciden kendi bilgisayarınızda oluşturulur. Aşağıdaki komutları depo kökünde çalıştırın.

| Platform | Komut | Notlar |
| --- | --- | --- |
| Web istemcisi | `node web/patchers/patch.mjs --upload <Host adresi>` | Hızlı Başlangıç'ın 3. adımıdır |
| macOS (Apple Silicon) | `node mac/patchers/desktop/patch.mjs` | macOS'te çalıştırın; `mac/output.noindex/RokBot.app` oluşturur |
| Windows (x64) | `node windows/patchers/desktop/patch.mjs` | Windows'ta çalıştırın; yükleyici ve taşınabilir sürüm `windows/output/` içine yazılır |
| Linux (x64 / arm64) | `node linux/patchers/desktop/patch.mjs --arch x64` | `.deb`, `.tar.gz` ve taşınabilir klasör `linux/output/` içine yazılır; arm64 için `--arch arm64` |
| Android | `node android/release/patch-android.mjs --input-apk <resmî.xapk> --output-apk <çıktı.apk> --dev-signing --keystore <anahtar dosyanız>` | Resmî paketi kendiniz sağlarsınız; anahtar dosyası yoksa oluşturulur ve sonraki yükseltmelerde aynısı kullanılmalıdır |
| iOS | `python3 ios/release/patch-ios.py --input <şifresi çözülmüş.ipa> --output <yeni klasör> --bundle-id dev.rokbot.local` | Şifresi çözülmüş resmî IPA'yı kendiniz sağlarsınız; çıktıyı kendi sertifikanızla imzalayıp kurarsınız |
| HarmonyOS NEXT (Topluluk · Beta) | Bkz. [RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT) (DevEco Studio otomatik imzalama veya `ohpm` + `hvigorw` + `hdc`) | Topluluk tarafından bağımsız olarak sürdürülen saf yerel ArkTS istemcisi (API 26, resmî paket gerekmez); temel özellikler değiştirilmemiş Host ile çalışır, gelişmiş özellikler için isteğe bağlı `host-patch/` gerekir |

- `--source` verilmediğinde masaüstü ve web araçları sabitlenmiş resmî yükleyiciyi indirir, boyutunu ve SHA-256 değerini doğrular. Masaüstü araçları Node.js 22.12+ ister.
- Resmî Android ve iOS paketlerini kendiniz sağlarsınız: Android paketi [APKPure](https://apkpure.com/grok-bot/ai.x.grok.bot) üzerinden, iOS paketi (IPA) [IPA Filezone](https://ipafilezone.com/app/x-corp/grok-bot/6794501026) üzerinden edinilebilir.
- İstemci kurulduktan sonra yönetici konsolunda **Computers & devices → Devices & pairing** altında 6 haneli eşleştirme kodu oluşturun ve istemciye Host adresini ve kodu girin.
- Sonraki yükseltmeler Host üzerinden yapılabilir: yönetici yeni yükleyiciyi **Client updates** altında yükleyip yayımlar. Eşleştirilmiş masaüstü ve Android istemcileri kendiliğinden denetler, doğrular ve yükseltir; iOS, `itms-services` veya bir AltStore / SideStore kaynağı üzerinden kurulur.
- **HarmonyOS NEXT (Topluluk sürümü):** `@qq124414` tarafından bağımsız olarak açık kaynak sürdürülen ([GitHub deposu](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT) · [LINUX DO başlığı](https://linux.do/t/topic/3313512)) saf ArkTS istemcisidir (API 26; telefon, katlanabilir ve tablet desteği, resmî paket gerekmez). Şu anda Beta aşamasındadır (2026-11-30 tarihli 1.27.0 temel alınmıştır); kişisel kullanım için DevEco Studio (HarmonyOS SDK 26) ile otomatik imzalama önerilir. Temel sohbet ve yönetim işlevleri değiştirilmemiş Host ile çalışır; QR eşleştirme, satır içi VNC, Huawei Push Kit ve kendi sunucunuzdan `.hap` güncellemesi için deponun isteğe bağlı `host-patch/` yaması gerekir. Denemeden önce Host verilerinizi yedekleyin; hata bildirimleri ve PR'ları o depoya iletin.

Desteklenen resmî sürümler, platforma göre seçenekler ve imzalama ayrıntıları için bkz. [İstemcileri Edinme](docs/clients.en.md).
<!-- clients:end -->

## Özellikler

Ayrıntılar ve ekran görüntüleri için bir grubu açın.

<details>
<summary><img src="docs/images/icons/server.svg" width="18" height="18" alt="" /> <strong>Kendi Sunucunuzda Barındırma ve Veri</strong>: verileriniz ve API anahtarlarınız kendi makinenizde kalır; modeli siz seçersiniz, 7 senaryo rotası ve yedekler</summary>

<img src="site/img/admin-models.webp" width="420" align="right" alt="Yönetici konsolu Sohbet modeli sayfası: sağlayıcılar, profiller ve varsayılan rota" />

- **Verileriniz makinenizde kalır:** Host ve yürütme masaüstü sunucunuzda Docker içinde çalışır; sohbetler, dosyalar, ayarlar ve API anahtarları yerel birimlerde tutulur ve her istemcide telemetri kapalıdır.
- **Kendi modellerinizi seçin:** OpenAI Chat Completions, OpenAI Responses ve Anthropic Messages ile çalışır; hangi sağlayıcı ve modeli kullanacağınıza siz karar verirsiniz.
- **Senaryoya göre model yönlendirme ve anında yeniden yükleme:** Girdi önerileri, bağlam sıkıştırma, bellek çıkarma, otomatik inceleme, alt ajanlar, rutinler ve proaktif hatırlatıcıların her biri kendi modelini ve akıl yürütme düzeyini kullanabilir; herhangi bir Bot'un da kendi modeli olabilir ve bekleyen model değişiklikleri zorla uygulanabilir.
- **Ana model başarısız olduğunda otomatik yedekleme:** Her rota en fazla 8 yedek model alır; hata durumunda RokBot otomatik olarak geçiş yapar ve akışı başlamış bir yanıtın ortasında asla model değiştirmez.
- **Grok Bot'tan geçiş yapın:** Yerel Grok Bot verilerini tek tıkla okuyun veya Grok Bot'un anılarını, becerilerini ve rutinlerini dışa aktarması için bir geçiş istemi kopyalayın; inceleyin, ardından yineleme olmadan istediğiniz sıklıkta içe aktarın. Bkz. [geçiş kılavuzu](docs/migrate-from-grokbot.md) (Çince).
- **Gruplanmış yönetici konsolu:** Yönetici konsolu 5 grup (`Daily`, `Bot`, `Computers & devices`, `Models & clients`, `System`) ve 24 sayfadan oluşur; her sayfa yalnızca kendi modüllerini yükler ve dar ekranlarda menüye katlanır.
- **Bulut hesabı gerekmez:** Tek kullanımlık 6 haneli bir kodla eşleştirin ve Host'a yerleşik Tailcat ağı, Tailscale veya bir HTTPS ters proxy üzerinden uzaktan erişin; çoklu kullanıcı modunda **System → Users** altından kullanıcı bazlı izinler, sanal bilgisayar erişimi ve model politikaları yönetilebilir (web istemcisinde çoklu hesap geçişi ve Android ile uyumlu mobil arayüz bulunur).

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-migrate.webp" width="200" alt="Android istemcisi Grok Bot'tan Geçiş sayfası" /><br /><sub>Grok Bot'tan geçiş</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/devices.svg" width="18" height="18" alt="" /> <strong>Her Platform ve 1.7.0 Yükseltmesi</strong>: Masaüstü ve Web 1.7.0, Web çoklu hesap ve Android ile uyumlu mobil arayüz, yeni Windows yükleyicisi</summary>

<img src="site/img/desktop-chat.webp" width="420" align="right" alt="Masaüstü sohbet penceresi" />

- **Altı platform:** Web, Mac, Windows, Linux (x64 / arm64), Android ve iOS aynı Host'a bağlanır; böylece bilgisayarınızda başlattığınız bir görevi telefonunuzdan takip edebilirsiniz.
- **Masaüstü 1.7.0 ve delta otomatik güncelleme:** macOS, Windows ve Linux masaüstü tabanları **1.7.0** sürümüne yükseltildi (yeniden tasarlanmış Windows kurulum sihirbazı ve kayan yazma alanından tekerlek kaydırma iletimi dâhil); 1.3.3'ten beri kendi Host'unuzdaki İstemci güncellemeleri üzerinden delta güncellemeleri destekler.
- **Web çoklu hesap ve mobil uyum:** Web istemcisi birleşik hesap/bağlantı geçişli çoklu hesap kasası ekler ve mobil düzen, kaydırma hareketleri ile oturum açmayı Android ile hizalar.
- **Android yerinde yükseltme:** Android sürümlerinin tümü (`1.27.0-rokbot.7`) RokBot sürüm anahtarıyla imzalanmıştır; yeni sürüm eskisini kaldırmadan üzerine kurulur, yerel ekranlar, sistem paylaşımı ve yerel görsel görüntüleyici sunar.

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/windows-installer/wizard-phases.png" width="300" alt="Aşama ilerlemesini gösteren yeniden tasarlanmış Windows kurulum sihirbazı" /><br /><sub>Windows kurulum sihirbazı</sub></td>
    <td align="center"><img src="docs/images/readme/web-settings-main.webp" width="300" alt="Web 1.7.0 Genel ayarlar, hesap/bağlantı değiştirici ve Bot avatarları" /><br /><sub>Web 1.7.0 ayarlar ve çoklu hesap</sub></td>
    <td align="center"><img src="docs/images/readme/web-login-mobile.webp" width="140" alt="Android düzeniyle eşleşen Web mobil giriş ekranı" /><br /><sub>Android uyumlu Web mobil</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>Sohbet Deneyimi</strong>: öneriler, satır içi tamamlama, akışlı ses, görsel üretimi, boyut sınırı olmayan yüklemeler</summary>

- **Girdi önerileri:** Yazma alanı odaklandığında, mevcut konuşmadan üretilen öneriler üstünde görünür ve tek dokunuşla gönderilir; boş bir sohbette yalnızca Host üzerinde tutulan ve istemciler arasında senkronize edilen hızlı ifadeleriniz gösterilir. Çubuğu tamamen veya yalnızca yapay zeka üretimi kısmını kapatabilirsiniz.
- **Satır içi tamamlama:** Siz yazarken gri hayalet metin cümlenin geri kalanını önerir; kabul etmek için Tab veya Sağ Ok tuşuna basın. IME uyumludur ve kendi anahtarına sahiptir.
- **Hızlı ve asla yanlış Bot'tan değil:** Öneriler Bot başına tutulur ve her Bot yanıtından sonra önceden getirilir; böylece odaklanmadan öneriye kadar geçen süre yaklaşık 1960 ms'den yaklaşık 165 ms'ye düşer; üretilirken bir parıltı görünür ve ayarlar Ayarlar'ın en üst düzeyinde yer alır.
- **Boyut sınırı olmadan yüklemeler:** Bilgisayarınız ile Bot'un çalışma alanı arasındaki dosyalar parçalar hâlinde aktarılır ve varsayılan olarak dosya başına boyut sınırı yoktur.
- **Görsel üretimi:** Görsel ve video üretiminin her biri kendi modelini alır, sonuçlar ek olarak gelir ve masaüstü medya görüntüleyici toplu indirmeyi destekler.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-suggestions.webp" width="200" alt="Yazma alanının üzerinde girdi önerileriyle Android istemcisi" /><br /><sub>Girdi önerileri</sub></td>
    <td align="center"><img src="site/img/android-image-generation.webp" width="200" alt="Görsel üreten bir tasarım Bot'uyla sohbet eden Android istemcisi" /><br /><sub>Görsel üretimi</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>Akışlı Sesli Aramalar ve Canlı Ayar</strong>: cümle bazlı ön getirmeli TTS, canlı ses/hız seçimi, VAD histerezisi ve mikrofon AGC</summary>

- **Cümle bazlı ön getirmeli TTS:** Model sesli arama sırasında metin akışı üretirken iç SSE kanalı (`voice-call-stream`) cümleleri bölerek sonraki cümleyi önceden sentezler; ilk ses gecikmesini düşürür ve sesli aramalarda boş yanıt tekrarını atlar.
- **Yedek önbellek ve pürüzsüz oynatma:** `VoiceSynthesis`, sağlayıcı/model başına WAV→PCM geri dönüşünü önbelleğe alır, küçük ses parçalarını `240 ms` başlangıç tamponuyla birleştirir ve önizlemelerde özgün WAV örnekleme hızını korur.
- **VAD histerezisi ve mikrofon AGC:** `VoiceActivity` çift eşikli histerezis ile cümle içi kesilmeleri önler, `normalizeAsrPcm` kısık sesleri dengeler ve Masaüstü/Web varsayılan olarak `autoGainControl: true` açar.
- **Arama çubuğu dişlisi ve Android girişi:** Arama çubuğundaki dişliyle Bot başına ses ve hız canlı seçilebilir; Android 1.27 sesli arama girişini varsayılan olarak gösterir.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-voice-call-settings.webp" width="380" alt="Web arama çubuğunda Bot başına canlı ses ve hız seçimi" /><br /><sub>Canlı ses ve hız seçici</sub></td>
    <td align="center"><img src="site/img/admin-voice.webp" width="380" alt="Yönetici konsolu ses sağlayıcıları ve çoklu ses kataloğu" /><br /><sub>Yönetici konsolu ses kataloğu</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>Görev İlerleme Kapsülü ve Proaktif Kontroller</strong>: Muse tarzı kapsül, canlı etkinlik özeti, durdurunca temizleme ve sessiz saatler</summary>

- **Muse tarzı görev ilerleme kapsülü:** Masaüstü, web ve Android üst çubuğunda açılıp kapatılabilen kapsül; etkin görev sayısı ve canlı yürütme özeti gösterir, kullanıcı turu durdurduğunda bitmemiş görevleri otomatik temizler.
- **Kişiliğe uyarlanabilir proaktif etkileşimler:** `proactive-engine` Bot'ların kişiliklerine uygun arka plan kontrolleri yapmasını sağlar; küresel/Bot bazlı sessiz saatler ve tek tıkla deneme mesajları desteklenir.
- **Özel senaryo rotası:** **Models** sayfası proaktif kontroller için hafif model atanabilen 7. senaryo rotasını (`proactive`) içerir.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-task-capsule.webp" width="380" alt="Üst çubukta canlı etkinlik özetiyle Muse tarzı görev ilerleme kapsülü" /><br /><sub>Web görev ilerleme kapsülü</sub></td>
    <td align="center"><img src="docs/images/readme/web-proactive-settings.webp" width="380" alt="Proaktif kontrol ayarları, sessiz saatler ve son geçmiş" /><br /><sub>Web proaktif ayarlar ve sessiz saatler</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-task-capsule.webp" width="190" alt="Android 1.27 sohbet başlığında Muse tarzı görev ilerleme kapsülü ve sesli arama düğmesi" /><br /><sub>Android 1.27 görev kapsülü</sub></td>
    <td align="center"><img src="docs/images/readme/android-task-progress.webp" width="190" alt="Android 1.27 Bot görevleri, arka plan çalışanları ve son etkinlikler" /><br /><sub>Android 1.27 görev ayrıntıları</sub></td>
    <td align="center"><img src="docs/images/readme/android-proactive-settings.webp" width="190" alt="Android 1.27 proaktif ayarlar, sessiz saatler ve Bot kişilik kuralları" /><br /><sub>Android 1.27 proaktif ayarlar</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/canvas.svg" width="18" height="18" alt="" /> <strong>Canvas</strong>: Botların oluşturduğu, kendi Host’unuzda barınan etkileşimli sayfalar</summary>

- **Bot'larınızdan etkileşimli sayfalar:** Bir Bot, resmî bir bulut olmadan kendi Host'unuz tarafından barındırılan web sayfaları, grafikler ve küçük araçları canvas olarak yazar.
- **Uygulama içinde açılır:** Web, masaüstü, Android ve iOS canvas'ları doğrudan uygulamanın içinde açar.
- **Varsayılan olarak özel, istendiğinde herkese açık:** Yeni bir canvas yalnızca size görünür; paylaşmak kopyalayabileceğiniz veya yeniden oluşturabileceğiniz herkese açık bir bağlantı oluşturur ve paylaşımı kaldırmak bağlantıyı anında iptal eder.
- **Bot ayrıntılarında Canvas listesi:** Bir Bot'un oluşturduğu her canvas'ı ayrıntılar sayfasından görün, açın ve yönetin.

</details>

<details>
<summary><img src="docs/images/icons/chart.svg" width="18" height="18" alt="" /> <strong>Kullanım İstatistikleri</strong>: her model çağrısı kaydedilir, her istemcide görülür, CSV olarak dışa aktarılır</summary>

<img src="docs/images/readme/android-usage.webp" width="200" align="right" alt="Android istemcisi kullanım raporu" />

- **Her çağrı kaydedilir:** Host her model çağrısının modelini, Bot'unu, süresini ve durumunu kaydeder.
- **Her istemcide:** Yönetici konsolu, masaüstü ve web ayarları, Android ve iOS'un tümünde zaman aralıkları, filtreler, eğilimler, kırılımlar ve istek başına ayrıntı içeren bir kullanım raporu bulunur.
- **CSV dışa aktarma:** Raporu CSV olarak dışa aktarın; API [docs/usage-report.md](docs/usage-report.md) (Çince) dosyasında açıklanmıştır.

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>Kendini Yöneten Botlar</strong>: bellek, rutinler, beceriler, yeni Botlar ve sohbet içi formlar</summary>

<img src="docs/images/readme/android-bot-detail.webp" width="200" align="right" alt="Rutinler, kitaplık, Bot'un bilgisayarı ve talimatlarıyla Android istemcisi Bot ayrıntıları" />

- **Bellek:** Bir Bot, kendi Host'unuzdaki uzun süreli belleğini güncelleyebilir ve hatırlayabilir.
- **Rutinler:** Bir Bot kendi rutinlerini düzenleyebilir ve çalışma geçmişlerini kontrol edebilir.
- **Görev ilerleme kapsülü ve proaktif kontroller:** Masaüstü, web ve Android'de Muse tarzı yüzen görev ilerleme kapsülü (katlanabilir, açılıp kapatılabilir, canlı yürütme özeti gösterir ve durdurulunca açık görevleri temizler) ile kişiliğe uyarlanabilir proaktif etkileşimler ve sessiz saatler bulunur.
- **Profil düzenlemeleri:** Bir Bot kendi profilini güncelleyebilir.
- **Beceri yazma:** Bir Bot kendi becerilerini yazabilir ve güncelleyebilir.
- **Yeni Botlar:** Bir Bot doğrudan yeni ajanlar oluşturabilir.
- **Akıl yürütme düzeyi:** Bir Bot kendi akıl yürütme düzeyini ayarlayabilir.
- **Sohbette formlar:** Bir Bot daha fazla bilgiye ihtiyaç duyduğunda, doldurmanız için konuşmada bir form açar.

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/users.svg" width="18" height="18" alt="" /> <strong>Grup Sohbetleri</strong>: tek bir grupta birlikte çalışan en fazla 6 Bot</summary>

- **Çoklu Bot grup sohbetleri:** Birlikte çalışmaları için grup başına en fazla 6 Bot olmak üzere birkaç Bot'u tek bir grupta bir araya getirin.
- **Android grup oluşturma masaüstüyle eşleşir:** Android artık grupları "Kime:" alıcı çubuğuyla tek sayfada oluşturur ve grupları masaüstüyle aynı şekilde adlandırır.
- **Seçerken oluşturun:** Üye seçiciden doğrudan yeni bir Bot oluşturup gruba ekleyebilirsiniz.
- **Otomatik geri alma:** Grup oluşturma başarısız olursa tamamlanan adımlar geri alınır, böylece yarım kalmış bir grup bırakılmaz.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-chat-list.webp" width="200" alt="Devam eden ve Okundu olarak gruplanmış Android istemcisi sohbet listesi" /><br /><sub>Duruma göre gruplanmış sohbet listesi</sub></td>
    <td align="center"><img src="docs/images/readme/android-create-group.webp" width="200" alt="Kime: alıcı çubuğuyla Android istemcisi Grup sohbeti oluşturma" /><br /><sub>Grup sohbeti oluşturma</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/palette.svg" width="18" height="18" alt="" /> <strong>RokBot'un Kendi Tasarımı</strong>: RokBot’un kendi denetimleri, hareketli avatarları ve simgeleri</summary>

- **RokBot'un kendi seçicileri ve denetimleri:** Model yönlendirme sayfalarındaki yerel sistem açılır menüleri, Android'de alt sayfalar olarak gösterilen RokBot tarzı menülerle değiştirilmiştir.
- **Açık ve koyu temalar:** Menüler, alt sayfalar ve ayarlar sistem temasını ve Çince veya İngilizce arayüzü izler.
- **Hareketli avatarlar:** Botlar varsayılan olarak 26 şekil arasında RokBot hareketli avatarlarını ve uygulama içi stil değiştiricisini kullanır.
- **Birleşik simgeler:** Masaüstü, uygulama içi ve Hakkında sayfası simgelerinin tümü RokBot işaretini kullanır.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-settings.webp" width="200" alt="RokBot üst düzey girdileriyle Android istemcisi Ayarlar" /><br /><sub>RokBot girdileriyle Ayarlar</sub></td>
    <td align="center"><img src="site/img/android-models.webp" width="200" alt="Android istemcisi model ayarları sayfası" /><br /><sub>Model ayarları</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/monitor.svg" width="18" height="18" alt="" /> <strong>Uzak Bilgisayar, Çoklu Box Kayıt Defteri ve Instabox</strong>: Bot başına bulut/yerel masaüstü, Box'sız mod ve yerel denetim</summary>

<img src="site/img/desktop-live-vnc.webp" width="420" align="right" alt="Bot'un bilgisayarını canlı izleyen ve devralan masaüstü istemcisi" />

- **Bot'un bilgisayarı:** Bot'u VNC üzerinden canlı olarak izleyebileceğiniz ve devralabileceğiniz yerleşik bir Linux masaüstü kapsayıcısı.
- **Uzak yürütme düğümleri, çoklu Box kayıt defteri ve tek tıkla Instabox:** Yönetici konsolunda **Computers & devices → Execution** altından birden çok yerel, uzak veya Instabox yürütme arka ucu kaydedilebilir, Bot başına `executionBoxId` bağlanabilir ya da `none` (Box'sız yerel yürütme) seçilebilir; Instabox API anahtarı girilerek bulut masaüstü tek tıkla kurulabilir.
- **Kendi bilgisayarınızda çalışın:** Bir Bot, Mac'te komutlar çalıştırabilir ve GUI'yi kontrol edebilir, Windows'ta ise yerel komutlar çalıştırabilir.
- **Açık port yok:** İstemciler dışarıya doğru Host'a bağlanır, bu nedenle bilgisayarınız asla bir port açmaz; hassas eylemler önce otomatik inceleme ve onay kartlarından geçer.
- **Okuma tek bir klasörle sınırlı değildir:** Bir Bot; SSH/GPG anahtarları, bulut ve GitHub CLI kimlik bilgileri, anahtar zincirleri, tarayıcı parolaları ve çerezleri, kimlik bilgisi dosyaları ve RokBot'un kendi oturum açma verileri (sembolik bağlantı üzerinden erişildiğinde de dâhil) hariç bilgisayarınızın herhangi bir yerinden dosya okuyabilir, klasör listeleyebilir ve kendi bilgisayarına dosya kopyalayabilir. Bilgisayarınıza yazma, silme ve dosya kopyalama işlemleri hâlâ önce onay veya otomatik incelemeden geçer.

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/terminal.svg" width="18" height="18" alt="" /> <strong>rokbot CLI</strong>: dağıtım, güncelleme, geri alma ve paketleme tek komutta</summary>

- **İşlemler için tek komut:** `rokbot`; dağıtım, yönetici kurulumu, ortam kontrolleri, güncelleme ve geri alma ile yerel paketlemeyi kapsar. Yalnızca Node.js 20+ gerektirir ve üçüncü taraf bağımlılığı yoktur.
- **Bir kez kurun:** `npm i -g rokbot` ile global kurun ya da hiç kurmadan `npx rokbot` çalıştırın; kaynak depoda `bash scripts/install-cli.sh` ile `rokbot` komutunu `~/.local/bin` içine de bağlayabilirsiniz. Ardından `rokbot doctor`, `rokbot init`, `rokbot up` ve `rokbot update` komutlarını kullanın.
- **Geri alabileceğiniz güncellemeler:** Her güncelleme önce yedek alır ve bir geri alma noktası kaydeder; böylece `rokbot rollback` sizi geri götürür; bkz. [CLI kılavuzu](docs/cli.md) (Çince).

</details>

Tam özellik kılavuzu için [docs/features.en.md](docs/features.en.md), daha fazla ekran için [Ekran Görüntüleri](docs/screenshots.en.md) ve son değişiklikler için [2026-12-05 sürüm notları](docs/releases/2026-12-05.md) (Çince) belgelerine bakın.

## Yeni Yönelimler & Yol Haritası

<img src="docs/images/icons/map.svg" width="22" height="22" alt="" /> Aşağıdaki özellikler geliştirme aşamasındadır veya planlanmaktadır ve **henüz kullanılamamaktadır**:

| Özellik | Açıklama | Durum |
| --- | --- | --- |
| iOS özellik eşliği | iOS istemcisinin satır içi tamamlama, uygulama içi canvas ve paylaşım ile diğer yeni özellikleri yakalaması | Geliştirme aşamasında |

## RokBot Yukarı Akıştan Nasıl Ayrılır

<img src="docs/images/icons/compare.svg" width="22" height="22" alt="" /> RokBot, yukarı akış açık kaynak projeleri olan [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) ve [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus) projelerinden türetilmiştir (bkz. [NOTICE](NOTICE)).

| Alan | Resmî uygulama | ProkBot | prokbot-plus | RokBot |
| --- | --- | --- | --- | --- |
| Barındırma ve yönetim | Resmî bulut | Kendi sunucusunda Docker | Kendi sunucusunda, ARM64 ve yedekleme/geri yükleme ile | Kaynak/imaj kurulumu, 5 grup 24 sayfalık yönetici konsolu ve tanılama |
| Çoklu kullanıcı ve izinler | Tek hesap | Tek kullanıcı | Tek kullanıcı | Kullanıcı bazlı yalıtım, tek kullanımlık davet, kullanıcı bazlı izin/model politikası, geri alma |
| Yürütme bilgisayarları (Box) | Resmî bulut | Tek Docker kapsayıcısı | Tek Docker kapsayıcısı | 3 kademeli Box (paylaşımlı/kişisel/havuz), çoklu Box kayıt defteri, Bot başına yönlendirme/Box'sız mod, tek tıkla Instabox |
| Model yönlendirme ve kullanım | Yalnızca resmî modeller | Kendi modelini getir | Bot başına rotalar ve yedeklemeler | 7 senaryo rotası (proaktif dâhil) + 8 yedek, anında model yenileme, TTFT/verim ve CSV raporları |
| Görev ve proaktif işbirliği | Resmî bulut | Yok | Yok | Muse tarzı görev ilerleme kapsülü (gizlenebilir/durdurulunca temizlenir) + kişiliğe uyarlanabilir proaktif kontroller |
| İstemciler ve güncellemeler | Resmî uygulamalar | macOS, iOS | Windows ve web ekler | Altı platform (Linux ve yerel Android 1.27 dâhil), masaüstü 1.7.0 delta güncelleme, Web çoklu hesap ve mobil uyum |
| Sohbet ve Botlar | Resmî bulut özellikleri | Çekirdek sohbet ve bulut masaüstü | Uygulama kataloğu, webhook'lar, kullanım istatistikleri | Girdi önerileri ve tamamlama, yerel canvas, kendini yöneten Botlar, 6 Botlu grup sohbeti, yerel dosya/GUI kontrolü |
| Gizlilik ve güvenlik | Resmî hesap ve telemetri | Telemetri kapalı | Telemetri kapalı | Her yerde telemetri kapalı, yalnızca yazılabilir API anahtarları, günlük maskeleme ve sembolik bağlantı koruması |

## Belgeler

<img src="docs/images/icons/book.svg" width="22" height="22" alt="" />

| Belge | İçerik |
| --- | --- |
| [docs/features.en.md](docs/features.en.md) | Tam özellik kılavuzu |
| [docs/screenshots.en.md](docs/screenshots.en.md) | Android, masaüstü ve yönetici konsolu ekran görüntüleri |
| [docs/cli.md](docs/cli.md) | rokbot CLI: dağıtım, yönetici, kontroller, güncelleme ve geri alma, paketleme (Çince) |
| [docs/migrate-from-grokbot.md](docs/migrate-from-grokbot.md) | Grok Bot'tan Botları, anıları, becerileri, rutinleri ve sohbetleri taşıma (Çince) |
| [docs/usage-report.md](docs/usage-report.md) | Kullanım raporu API'si ve ekran yapısı (Çince) |
| [docs/multi-tenant.en.md](docs/multi-tenant.en.md) | Tek Host'u birden fazla kişiyle paylaşma: roller, yalıtım, 3 kademeli Box modu, geri alma (İngilizce) |
| [docs/multi-tenant-troubleshooting.en.md](docs/multi-tenant-troubleshooting.en.md) | Çok kullanıcılı sorun giderme: box 503, geri alma dizinleri, üye 403, tanılama (İngilizce) |
| [docs/deployment.en.md](docs/deployment.en.md) | Dağıtım adımları, betik bayrakları, başlatma ve model kurulumu |
| [docs/clients.en.md](docs/clients.en.md) | Desteklenen sürümler, platform başına derleme komutları ve Host dağıtımı |
| [docs/architecture-overview.en.md](docs/architecture-overview.en.md) | Mimariye genel bakış |
| [docs/faq.en.md](docs/faq.en.md) | SSS ve dağıtım/uyumluluk notları |
| [docs/releases/2026-12-05.md](docs/releases/2026-12-05.md) | 2026-12-05 sürüm notları (Çince) |
| [docs/releases/2026-12-03.md](docs/releases/2026-12-03.md) | 2026-12-03 sürüm notları (Çince) |
| [docs/releases/2026-12-02.md](docs/releases/2026-12-02.md) | 2026-12-02 sürüm notları (Çince) |
| [docs/AGENT_DEPLOY.en.md](docs/AGENT_DEPLOY.en.md) | Yapay zeka kodlama ajanları için dağıtım kılavuzu |
| [docs/AI-INSTALL.en.md](docs/AI-INSTALL.en.md) | `host/deploy.py` dağıtımı, işlemler ve yedekleme/geri yükleme |
| [docs/ARCHITECTURE.en.md](docs/ARCHITECTURE.en.md) | Tam teknik mimari ve dizin düzeni |
| [docs/PATCHING_WORKFLOW.en.md](docs/PATCHING_WORKFLOW.en.md) | Yama temelleri ve bakım iş akışı |
| [docs/REBRAND_COMPAT.md](docs/REBRAND_COMPAT.md) | Yeniden adlandırma kayıt defteri ve eski kurulumlardan geçiş |
| [tests/e2e/README.md](tests/e2e/README.md) | Uçtan uca testlerin nasıl çalıştırılacağı |
| [SECURITY.md](SECURITY.md) | Güvenlik açığı bildirimi ve dağıtım güvenliği tavsiyeleri |

## Topluluk

RokBot topluluk grubu, Çince konuşulan bir QQ grubudur; bir sorunla karşılaşırsanız önce orada sorabilirsiniz.

Grup numarası: **750656288**

Katılma bağlantısı: [rokbot topluluk grubuna katıl](https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info)

## Lisans

<img src="docs/images/icons/scale.svg" width="22" height="22" alt="" /> RokBot, [RokBot Ticari Olmayan Lisans 1.0](LICENSE) altında lisanslanmıştır: kişisel kullanım, kendi sunucunuzda barındırma, inceleme, değiştirme ve ticari olmayan yeniden dağıtıma izin verilir ve her türlü ticari kullanım yasaktır. ProkBot'tan türetilen kısımlar da [ProkBot Ticari Olmayan Lisans 1.0](LICENSES/ProkBot-Noncommercial-1.0.txt) kapsamında kalır. Türetme ve üçüncü taraf bildirimleri için [NOTICE](NOTICE) dosyasına, uyumluluk notları için [docs/faq.en.md](docs/faq.en.md#distribution--compliance) belgesine bakın.

## Teşekkürler

RokBot, [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) ve [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus) üzerine kuruludur ve `rakazo`'nun kendi sunucuda barındırma dağıtımı çalışmasından yararlanmıştır. Hepsine ve topluluk HarmonyOS NEXT yerel istemcisini ([RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT)) bağımsız olarak sürdüren `@qq124414`'e teşekkür ederiz. Dostlar: [LINUX DO](https://linux.do).

## Sorumluluk Reddi

RokBot bağımsız bir açık kaynak projesidir ve xAI, resmî Grok Bot veya Cursor / Anysphere ile bağlantılı değildir veya bunlar tarafından desteklenmez; Grok, Grok Bot ve ilgili adlar ile markalar kendi sahiplerine aittir. Lütfen güvenlik sorunlarını [SECURITY.md](SECURITY.md) üzerinden özel olarak bildirin.
