# Kalkan — Kısa Teknik Denetim Raporu (v1.1 çalışması, 1. kontrol noktası)

Yöntem: README'ye güvenilmedi; kod okundu, kritik yollar (şifreleme, ağ, depo, günlük, DM, yetki) hedefli incelendi, bulgular **testle** doğrulandı.
Sınır: Gerçek Discord'a bağlanan entegrasyon testi **yoktur**; tüm testler sahte (mock) nesnelerle çalışır (bkz. en alt).

## Bulunan ve düzeltilen sorunlar

| # | Önem | Bulgu | Düzeltme | Test |
|---|------|-------|----------|------|
| 1 | Yüksek | Toplu kurtarma DM'i, onay vermemiş tüm kayıtlı üyelere gidiyordu (spam/ToS riski, gizlilik) | Yalnızca **gönüllü kayıt (opt-in)** olanlara; izin geri çekilebilir; bot/ayrılmış üye hariç | recovery.test (7 senaryo) |
| 2 | Yüksek | Günlük maskeleyici, yakalama grubu olmayan desenlerde token'ı maskelemek yerine **konum + tüm satırı** yazıyordu (sır sızıntısı) | `typeof` kontrolüyle düzeltildi | security.test › logger (regresyon) |
| 3 | Yüksek | Dış istekler (indirme/yönlendirme) SSRF'ye karşı yetersizdi | `src/net.js`: yalnız HTTPS, özel/yerel IP (IPv4/IPv6/mapped/NAT64) engeli, bağlantı anında DNS doğrulaması (rebinding), elle yönlendirme izleme + sınır, akışta boyut sınırı | security.test › net (5 test) |
| 4 | Yüksek | Anahtar: parolanın SHA-256'sı, kısa parola kabul, rotasyon yok, sürüm bilgisi yok | scrypt, ≥12 karakter, sürümlü KLK2 zarfı (başlık AAD ile doğrulanır), `DATA_KEY_OLD` ile rotasyon, v1 verisi hâlâ çözülür | security.test › crypto (4 test) |
| 5 | Orta | Depo yazımında fsync yoktu; bozulmada sessiz sıfırlanabiliyordu | fsync + `.bak/.bak2`, bozuk dosya silinmeden saklanır, `loadStatus` sahibe DM ile bildirilir | security.test › store |
| 6 | Orta | Olay günlüğü dosya adı kullanıcı/sunucu girdisinden türüyordu (yol geçişi riski); saklama süresi yoktu; silme isteğinde kimlik kalıyordu | Ad temizleme, `purgeOlderThan`, `anonymizeUser` | security.test › privacy |
| 7 | Orta | Link tespiti `start.sh`, `Main.java` gibi dosya adlarını link sayıp yanlış alarm veriyordu; CDN üzerindeki `.exe` serbestti | Kademeli TLD denetimi, CDN'de medya dışı engel | security.test › links |
| 8 | Orta | Periyodik görevler üst üste binebiliyordu; hata yönetimi dağınıktı | Çakışmasız zamanlayıcı + metrikler; merkezî yönlendirici (hata kimliği, uygulama tarafı yetki, iç ayrıntı sızmaz) | security.test › router |
| 9 | Orta | Çift `/verilerimi-sil` kaydı; kimlik verisi silme eksikti | Tek komut, sağlayıcı tabanlı silme/döküm (`/verilerim`, `/veri-indir`), yetkili erişim kaydı | security.test › privacy |
| 10 | Düşük | `start.sh` günlüğü `tee` ile şişiriyor, kırpma yalnızca yeniden başlatmada | Günlüğü bot döndürür (2 MB × 3); betik yalnız `supervisor.log` yazar; çıkış kodu 3 = bellek sınırı | tools/check.js |
| 11 | Düşük | Sağlık izleme yoktu | `data/health.json` kalp atışı + `tools/healthcheck.js` + bellek bekçisi (`MAX_RSS_MB`) | core testleri |

## Hâlâ açık / henüz yapılmadı (dürüst liste)

- Anti-nuke: güvenilir hesap ele geçirilme alarmı, webhook/sticker/entegrasyon sayaçları, panik için ikinci kişi onayı, sunucuya göre uyarlanan eşikler **henüz yok** (eşikler elle ayarlanabilir).
- Yedek: sürümleme/bütünlük doğrulama/önizleme/tatbikat ve kimlik eşleme iyileştirmeleri sürüyor; **mesaj geçmişi ve sunucu sahipliği geri yüklenemez** (Discord izin vermez).
- Dosya taraması yalnızca **statik**tir (imza/hash/VirusTotal); "güvenli" iddiası yoktur. Sihirli bayt (magic byte) denetimi `files.js` içinde ekleniyor.
- Yeni özellik modülleri (moderasyon vakaları, ticket, kurulum sihirbazı, anket, etkinlik, topluluk araçları) sırada.
- i18n altyapısı hazır (tr/en/az) ama mevcut modül metinlerinin çoğu hâlâ Türkçe sabit metindir.
- Veri deposu JSON'dur (küçük/orta sunucular için); çok büyük sunucularda SQLite gerekebilir — şimdilik eklenmedi.
- Telefonda barındırma 7/24 **garanti edilemez**: Android pil yönetimi Termux'u kapatabilir.

## Test kapsamı ve sınırları

- `npm test`: 122 otomatik test, hepsi **yerel/sahte** (Discord ve internet gerekmez). `node tools/check.js`: söz dizimi + sahte başlatma + komut şeması (28 komut, sınır 100).
- Gerçek Discord'da **doğrulanmayanlar:** hız sınırı davranışı, izin/rol sırası hataları (50013), gerçek DM kapalı durumları, OAuth uçtan uca, gerçek sunucu silinmesi. Bunlar küçük bir deneme sunucusunda elle denenmeli.

---

# 2. denetim — moderasyon ve koruma sertleştirmesi (Aralık 2026)

Yöntem: Otomatik moderasyon, dosya/link filtresi, anti-nuke, risk, süreli yetki (JIT) ve Gigglo tarafındaki `/purge` kod okunarak incelendi; her bulgu için önce **düzeltmeden önce başarısız olan** test yazıldı (eski kodla çalıştırılarak doğrulandı). Testler yine sahte nesnelerle çalışır; gerçek Discord'da doğrulanmamıştır.

| # | Önem | Bulgu | Düzeltme | Test |
|---|------|-------|----------|------|
| 12 | Yüksek | **Yönlendirilen (forward) mesajlar ve anketler hiçbir kurala takılmıyordu**: metin ve dosyalar `message.content` yerine `messageSnapshots` / `poll` içinde olduğundan davet, sahte link, zararlı dosya yönlendirmeyle filtreyi aşıyordu | `messageParts()`: kendi metin + yönlendirilen metin + anket soru/şıkları ve tüm ekler taranır | automod › forward, anket, messageParts |
| 13 | Yüksek | **Webhook mesajları tamamen atlanıyordu**: sızan bir webhook adresiyle sahte nitro linki serbestçe basılabiliyordu | Yalnızca bilinen sahte/taklit alan adları silinir + yöneticiye "yüksek" uyarı; meşru RSS/GitHub/duyuru webhook'larına dokunulmaz | automod › webhook |
| 14 | Orta | **Yanlış pozitifler kademeli cezaya yükseliyordu**: bilinmeyen bir link (ör. yeni bir GIF servisi) birkaç mesajda 5 dk → 1 sa → 6 sa susturmaya çıkıyordu | Zevk kuralları (genel link, büyük harf, emoji, satır) `soft` işaretlendi; yalnızca bunlar ihlal edildiyse ceza `automod.punish.softMax` (varsayılan **uyarı**) ile sınırlı. Davet, sahte link, flood, dosya vb. değişmedi | automod › yumuşak kurallar, softMax |
| 15 | Orta | Dosya adına eklenen sondaki nokta/boşluk veya görünmez karakter (`setup.exe.`, `a.ex<ZWSP>e`) uzantı denetimini atlatıyordu; engelli liste eski sunucularda kısaydı (`.apk .msp .vhdx` vb. yoktu) | `cleanName()`; `EXTRA_BLOCKED_EXT` her sunucuda birleştirilir (sunucu `allowExt` / izinli rol / kanal ile yine serbest bırakabilir); link filtresi de aynı listeyi kullanır | files › dosya adı, ek uzantılar |
| 16 | Orta | Tek mesajda çok sayıda kısaltılmış link, her biri için dışarıya istek attırıyordu | Mesaj başına en fazla 3 çözümleme; fazlası engellenir | automod › kısaltıcı sınırı |
| 17 | Yüksek | **Anti-nuke tek işaretle susuyordu**: bir işlem türü tetiklenince aynı kişinin diğer türleri (ör. kanal silme sonrası toplu ban) 10 dk boyunca sayılmıyordu; uyarı anahtarı da tek olduğundan 10 sn içindeki ikinci alarm yutulabiliyordu | İşaret ve uyarı anahtarı **tür başına** | antinuke › tür başına işaret |
| 18 | Orta | Sticker silme sayılmıyordu; `/bot-allow` ile izin verilen ticket/moderasyon botları normal eşikle (kanal kapatırken) atılıyordu | `stickerDelete` sayacı (varsayılan 5, ayarlanabilir); izinli botlara 3 kat eşik (sızmış bot token'ı yine saniyeler içinde yakalanır) | antinuke › sticker, izinli bot |
| 19 | Orta | Risk: bir moderatör gece baskını art arda banlayınca her ban "olağandışı saat / yeni hesap / yeni üye" puanını yeniden ekliyor, **meşru yetkili kendi kendini kilitliyordu** | Aynı sinyal türü kişi başına 30 dakikada bir kez | risk › denetim sinyalleri |
| 20 | Yüksek | **JIT: süre bitince rol alınamazsa hata yutuluyor, kayıt "bitti" sayılıyordu** → geçici yönetici rolü hesapta süresiz kalabiliyordu | Başarısızlıkta durum `removing`, anında **kritik uyarı**, 2 dakikada bir (en çok 30 kez) yeniden deneme, yeniden başlatmada devam; üye ayrılmış / rol zaten yoksa kayıt kapanır; `/elevate list` 🔴 gösterir | jit.test |
| 21 | Orta | Gigglo `/purge`: yalnızca komutun yazıldığı kanaldaki yetki denetleniyordu; `channel:` seçeneğiyle **görmediği bir kanalı** temizleyebilir veya `contains` ile içeriğini yoklayabilirdi | Hedef kanalda çağıranın Kanalı Gör + Mesaj Geçmişi + Mesajları Yönet yetkisi şart (bot sahipleri muaf) | purge.test |

| 22 | Yüksek | **Ortak üst rol = durdurulamayan bot** (gerçek nuke testi): iki bota da aynı "Administrators" rolü verilmişti; Discord'da en yüksek roller **eşit** olunca Yönetici yetkisi bile atmaya/rol almaya izin vermez. Kalkan her seferinde yalnızca "bot atılamadı (rol sırasını kontrol et)" / "Başarısız (yetki yok olabilir)" diyordu, neden söylenmiyordu | `rankOver/rankProblem`: eşit / yukarıda / sahip ayrımı; uyarılar somut nedeni ve çözümü yazar ("en yüksek rolü "Administrators" benimkiyle aynı; rolümü onun üstüne sürükle"). Atılamayan botun elimizdeki yetkileri alınır (düzenlenebilir kritik roller, kendi `managed` bot rolünün yetkileri) | antinuke › kick başarısız (eşit/yukarıda), yetki alma; risk › başarısız müdahale nedeni |
| 23 | Yüksek | Sorun saldırıdan **önce** görünmüyordu: `/security` yalnızca "başka botta Yönetici var" diyordu, rol sırası denetlenmiyordu | Yeni madde "Benimle aynı seviyede ya da üstünde tehlikeli bot yok" (ağırlık 8) + 6 saatte bir ve izinli bot eklenince **günde en çok bir** "Durduramayacağım botlar" uyarısı (`ctx.hierarchy.check`). Güvendiğin (`/bot-allow`) botlar sayılmaz | antinuke › ortak üst rol uyarısı, /security |
| 24 | Yüksek | **Restore, saldırganın kendi açtığı çöp kanalları geri yaratıyordu**: saldırgan önceki turdan kalan / kendi açıp sildiği `unrivaled-familia` kanallarını silince onlar "silinen kanal" sayılıp Kalkan tarafından yeniden açılıyordu (Denetim Kaydı: "Kalkan: anti-nuke restore sebebiyle") | Saldırganın kendi oluşturduğu (6 saat) ve Kalkan'ın kendi geri yüklediği kanal/roller geri yüklenmez; aynı ad/tür 3+ kez gelirse (yedekte yoksa) spam sayılıp atlanır; saldırı başına üst sınır (15 dk'da 80 kanal / 40 rol) | antinuke › restore filtresi, döngü, bütçe; backup › spam yığını |
| 25 | Orta | **Restore döngüsü**: saldırgan Kalkan'ın geri yüklediği kanalı yeniden silince yeniden yaratılıyor, bu sonsuza kadar sürebiliyordu | Geri yüklenen kimlikler hatırlanır; saldırgan silse bile tekrar yaratılmaz | antinuke › restore döngüsü yok |
| 26 | Orta | Oluşturma yağmurunda (kanal/rol ×6) uyarı yanıltıcı "Geri yükleme yapılamadı (yedek yok?)" yazıyordu ve saldırganın açtığı yüzlerce kanal sunucuda kalıyordu | Oluşturma yağmurunda geri yükleme denenmez; saldırganın son 30 dakikada açtığı kanal/roller silinir (`antinuke.autoClean`, varsayılan açık). Sunucu sahibi, bot sahibi, güvenilir kişi ve `/bot-allow` botları için **çalışmaz** | antinuke › temizlik, temizlik istisnaları |
## Bilinçli olarak değiştirilmeyenler / açık notlar

- **Rol eşitliği kod ile aşılamaz:** Discord, bir üyenin kendi en yüksek rolüne eşit/üstteki birini atmasına, banlamasına veya rollerini almasına Yönetici yetkisi olsa bile izin vermez. Kalkan bunu *önceden uyarır* ve saldırı anında nedenini söyler; asıl çözüm Sunucu Ayarları → Roller'de Gigglo'nun rolünü diğer botların rollerinin üstüne sürüklemek ve iki bota aynı rolü vermemektir.

- Yeni sunucularda genel link filtresi **açık** kalır (adaptör testiyle sabitlenmiş bir tercih); artık yalnızca uyarı verir. Sunucu `automod.punish.softMax` ile sertleştirebilir.
- `/purge`, `/floodguard`, `/botprofile` içindeki bot sahibi muafiyeti bilinçlidir.
- Eklenmedi (yanlış alarm riski / karmaşıklık): kanal izin yazma (ChannelOverwrite) yükseltme koruması, toplu susturma sayacı. `aiguard` yönlendirilen içeriği taramaz. `panic`, `backup`, `recovery`, `oauth`, `watchlist`, `privacy`, `modcheck` bu turda derinlemesine denetlenmedi.
- Bal küpü (honeypot) kanalına yazan **herkesi** (yetkili dahil) susturur; tasarım gereği.
