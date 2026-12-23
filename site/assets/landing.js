// Landing page: Turkish text and the live numbers.
GI18n.add('tr', {
  'meta.title': 'Gigglo: Tek bot. Sonsuz olasılık.',
  'hero.eyebrow': 'DISCORD botu · EN / TR', 'hero.h1a': 'Tek bot.', 'hero.h1b': 'Sonsuz olasılık.',
  'hero.lead': 'Discord sunucun için oyunlar, müzik, ticket, moderasyon ve yerleşik koruma. Bir kez kur, sonra her şeyi temiz bir web panelinden yönet.',
  'hero.add': 'Discord\'a ekle', 'hero.dash': 'Paneli aç', 'hero.t1': 'English ve Türkçe', 'hero.t2': 'Kutudan çıktığı gibi çalışır', 'hero.t3': 'Telefondan yönet',
  'hero.shot': 'Bir sunucunun genel bakışını gösteren Gigglo paneli',
  'feat.eyebrow': 'Hepsi tek botta', 'feat.h2': 'Sunucunun ihtiyacı olan her şey, birbirine eklemen gereken hiçbir şey yok', 'feat.p': 'Üyelerin için eğlence, yetkililer için araçlar, herkes için koruma.',
  'f1.t': 'Oyunlar ve ekonomi', 'f1.p': 'Ortak bir ekonomiyle onlarca oyun: bahis oyna, blöf yap, yarış ve sıralamada yüksel.',
  'f2.t': 'Müzik', 'f2.p': 'Ses kanallarında şarkı çal; temiz bir oynatıcı paneli ve arama sonuçlarından seçme imkânı.',
  'f3.t': 'Güvenlik', 'f3.p': 'Anti-nuke, baskın ve dolandırıcılık koruması, dosya kontrolü ve otomatik yedekler; her sunucuda açık.',
  'f4.t': 'Moderasyon', 'f4.p': 'Uyar, sustur, at ve banla; ceza geçmişi, mod kaydı ve tekrarlanan uyarılardan sonra otomatik adımlar.',
  'f5.t': 'Ticket', 'f5.p': 'Özel kanallar, öncelikler, döküm ve yıldız puanı ile destek ticketları.',
  'f6.t': 'Voice Arena', 'f6.p': 'Ses kanalların için XP, görevler, drop\'lar, özel odalar ve parti oyunları.',
  'f7.t': 'Yapay zekâ asistanı', 'f7.p': 'Soru sor, ekran görüntüsü ya da kod paylaş; yapay zekâ dolandırıcılıkları ve riskli dosyaları fark etmeye yardım eder.',
  'f8.t': 'Sunucu kurulumu', 'f8.p': 'İstediğin sunucuyu anlat, Gigglo rolleri, kanalları ve izinleri senin için kursun.',
  'f10.t': 'Rol panelleri', 'f10.p': 'Üyeler rollerini butonlarla ya da menüyle kendileri seçer. Paneli web\'den ya da /roles ile tasarla.',
  'f9.t': 'English ve Türkçe', 'f9.p': 'Her sunucu kendi dilini seçer. Komutlar her yerde aynı kalır.',
  'dash.eyebrow': 'Panel', 'dash.h2': 'Sunucunu her cihazdan yönet', 'dash.p': 'Discord ile giriş yap ve Gigglo\'yu birkaç dokunuşla ayarla. Hatırlanacak komut yok, oluşturulacak şifre yok.',
  'dash.c1b': 'Güvenli giriş.', 'dash.c1': 'Kim olduğunu Discord doğrular. Bir sunucuyu sadece onu yönetenler değiştirebilir.',
  'dash.c2b': 'Hepsi tek yerde.', 'dash.c2': 'Güvenlik, moderasyon, ticket, ses odaları, oyunlar ve yapay zekâ anahtarı.',
  'dash.c3b': 'Kontrol edilir ve kaydedilir.', 'dash.c3': 'Her değer doğrulanır ve son değişiklikler listelenir; hiçbir şey gizlice olmaz.',
  'dash.c4b': 'Telefon için tasarlandı.', 'dash.c4': 'Panel önce mobil düşünülerek, İngilizce ve Türkçe hazırlandı.', 'dash.shot': 'Telefonda Gigglo paneli',
  'sec.eyebrow': 'Güvenlik', 'sec.h2': 'İlk dakikadan itibaren açık koruma', 'sec.p': 'Gigglo sunucuları gerçekten yıkan şeylere göz kulak olur; ne kadar sıkı olacağına sen karar verirsin.',
  'sec.c1b': 'Anti-nuke.', 'sec.c1': 'Toplu silme, ban ve atmayı durdurur, kaybolanı geri getirir.',
  'sec.c2b': 'Baskın kalkanı.', 'sec.c2': 'Toplu girişleri ve çok yeni hesapları yakalar.',
  'sec.c3b': 'Dosyalar ve gizli bilgiler.', 'sec.c3': 'Tehlikeli dosyaları engeller, sızan tokenları yayılmadan siler.',
  'sec.c4b': 'Kurallar senin.', 'sec.c4': 'Üç koruma seviyesi ve güvenilir roller ile kanallar için muafiyetler.',
  'sec.card': 'Koruma', 'sec.on': 'Aktif', 'sec.r1': 'Anti-nuke', 'sec.r1s': 'Toplu silme, ban ve atma koruması', 'sec.r2': 'Baskın kalkanı', 'sec.r2s': 'Toplu girişler ve yeni hesaplar',
  'sec.r3': 'Dosya koruması', 'sec.r3s': 'Riskli dosyalar erkenden durdurulur', 'sec.r4': 'Token koruması', 'sec.r4s': 'Sızan gizli bilgiler silinir', 'sec.r5': 'Otomatik yedek', 'sec.r5s': 'Roller ve kanallar düzenli kaydedilir',
  'stat.servers': 'sunucu', 'stat.members': 'üye', 'stat.commands': 'komut',
  'cta.h2': 'Gigglo\'yu denemeye hazır mısın?', 'cta.p': 'İki tıkla sunucuna ekle, sonra paneli açıp kendine göre ayarla.', 'cta.cmds': 'Komutlara göz at',
});
GI18n.apply();

(async () => {
  try {
    const s = await GUI.json('/api/public/stats');
    // Numbers only help once they are worth showing ("1 servers" would not): the strip stays hidden for a young bot.
    if (!(s.servers >= 5)) return;
    const put = (id, n) => { const el = document.getElementById(id); if (n > 0) { el.querySelector('b').textContent = GUI.fmt(n); el.hidden = false; return true; } return false; };
    const shown = [put('stat-servers', s.servers), put('stat-members', s.members), put('stat-commands', s.commands)].some(Boolean);
    document.getElementById('stats').hidden = !shown;
  } catch { /* the numbers are a bonus */ }
})();
