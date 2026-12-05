'use strict';
// Turkish texts for src/modules/honeypot.js (key = English source text).
module.exports = {
  "A message was sent to the trap channel from the SERVER OWNER's account": "Tuzak kanalına SAHİP hesabından mesaj yazıldı",
  "<@{uid}> wrote in the trap channel. A normal user never does this; the account may have been compromised, or this was a test.": "<@{uid}> tuzak kanalına yazdı. Normal kullanıcı bunu yapmaz; hesap ele geçirilmiş olabilir ya da bu bir testti.",
  "Timed out for 24 hours": "24 saat susturuldu",
  "{del} messages deleted": "{del} mesaj silindi",
  "Wrote in the trap channel": "Tuzak kanalına yazdı",
  "Trap channel triggered": "Tuzak kanalı tetiklendi",
  "<@{uid}> ({code}) wrote in the trap channel.\nActions taken: {v}\n\nIf this is a genuine user, you can release them with `/member rollback` and by removing the timeout.": "<@{uid}> ({code}) tuzak kanalına yazdı.\nAlınan önlemler: {v}\n\nGerçek kullanıcıysa `/member rollback` ve susturmayı kaldırarak serbest bırakabilirsin.",
  "failed (the bot may lack permissions)": "yapılamadı (yetki yetersiz olabilir)",
  "🔒 Only bot owners can change this setting.": "🔒 Bu ayarı yalnızca bot sahipleri değiştirebilir.",
  "✅ Trap channel record removed.": "✅ Tuzak kanalı kaydı kaldırıldı.",
  "WARNING: Do not write in this channel! Any account that writes here is automatically timed out for security.": "DİKKAT: Bu kanala yazma! Yazan hesap güvenlik nedeniyle otomatik susturulur.",
  "🍯 DO NOT write in this channel": "🍯 Bu kanala YAZMA",
  "✅ Trap channel set up: <#{chId}>\nTip: move the channel to the **very bottom** of the channel list. The channel must stay visible to everyone so compromised accounts can see it too.": "✅ Tuzak kanalı kuruldu: <#{chId}>\nİpucu: kanalı kanal listesinin **en altına** taşı. Kanal herkese açık kalmalı ki ele geçirilmiş hesaplar da görebilsin.",
  "❌ Could not create the channel: {message}": "❌ Kanal oluşturulamadı: {message}",
  "This channel is a security trap. Any account that writes here is **automatically timed out for 24 hours**.\nUse the other channels for normal chat.": "Bu kanal bir güvenlik tuzağıdır. Buraya yazan her hesap **otomatik olarak 24 saat susturulur**.\nNormal sohbet için diğer kanalları kullan.",
};
