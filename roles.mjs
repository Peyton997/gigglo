// Self-assignable roles for Gigglo. Settings are isolated per guild in PostgreSQL.
import {
  ActionRowBuilder, ChannelType, EmbedBuilder, MessageFlags,
  PermissionFlagsBits as P, SlashCommandBuilder, StringSelectMenuBuilder,
} from 'discord.js';

const CUSTOM_ID = 'gigglo:roles:pick';
const MAX_ROLES = 25;
const BLOCKED = ['Administrator','ManageGuild','ManageRoles','ManageChannels','ManageWebhooks','ManageMessages','ManageThreads','ManageEvents','BanMembers','KickMembers','ModerateMembers','ManageNicknames','ViewAuditLog','MentionEveryone','ManageEmojisAndStickers','ManageGuildExpressions'];
const TEXT = {
 en:{title:'🎭 Pick your roles',desc:'Choose roles from the menu. Choose a role again to take it off.',footer:'You can select multiple roles, one at a time.',placeholder:'Choose roles...',noPerm:'You need **Manage Roles** to configure this panel.',botPerm:'I need **Manage Roles** and my highest role must be above every selectable role.',unsafe:'This role cannot be self-assigned because it is managed or has privileged permissions.',hierarchy:'I cannot manage that role. Move my highest role above it.',added:'{role} is now available in the role menu.',updated:'Updated the menu label for {role}.',exists:'That role is already in the menu.',removed:'{role} was removed from the role menu.',missing:'That role is not in the self-assignable list.',limit:'A panel can contain up to {max} roles.',none:'No self-assignable roles have been configured yet.',nonePanel:'Add at least one safe role with /roles add first.',sent:'Role panel posted or updated in {channel}.',badColor:'Use a six-digit hex color, e.g. #5865F2.',badChannel:'Choose a text or announcement channel.',unavailable:'No configured roles can currently be managed by the bot.',list:'Self-assignable roles',selectAdded:'Added {role} to your roles.',selectRemoved:'Removed {role} from your roles.',selectUnavailable:'That role is no longer available. Contact a server admin.',selectFailed:'I could not update your role. Check my Manage Roles permission and role position.'},
 tr:{title:'🎭 Rollerini seç',desc:'Menüden rollerini seç. Bir rolü kaldırmak için yeniden seç.',footer:'Birden fazla rol alabilirsin; her seferinde bir rol seç.',placeholder:'Rol seç...',noPerm:'Bu paneli ayarlamak için **Rolleri Yönet** iznine ihtiyacın var.',botPerm:'**Rolleri Yönet** iznine ihtiyacım var ve en yüksek rolüm seçilebilir rollerin üstünde olmalı.',unsafe:'Bu rol yönetilen bir rol veya ayrıcalıklı izinlere sahip olduğu için seçilemez.',hierarchy:'Bu rolü yönetemiyorum. Botun en yüksek rolünü bunun üzerine taşı.',added:'{role} artık rol menüsünde kullanılabilir.',updated:'{role} için menü etiketi güncellendi.',exists:'Bu rol zaten menüde.',removed:'{role} rol menüsünden kaldırıldı.',missing:'Bu rol kendi kendine alınabilir roller listesinde yok.',limit:'Bir panel en fazla {max} rol içerebilir.',none:'Henüz kendi kendine alınabilir rol ayarlanmamış.',nonePanel:'Önce /roles add ile en az bir güvenli rol ekle.',sent:'Rol paneli {channel} kanalında gönderildi veya güncellendi.',badColor:'Altı haneli hex renk kullan. Örnek: #5865F2.',badChannel:'Bir yazı veya duyuru kanalı seç.',unavailable:'Botun şu anda yönetebileceği rol bulunmuyor.',list:'Kendi kendine alınabilir roller',selectAdded:'{role} rolünü aldın.',selectRemoved:'{role} rolünü kaldırdın.',selectUnavailable:'Bu rol artık kullanılamıyor. Sunucu yöneticisine ulaş.',selectFailed:'Rolünü güncelleyemedim. Rolleri Yönet iznimi ve rol sıramı kontrol et.'},
 az:{title:'🎭 Rollarını seç',desc:'Menyudan rolları seç. Rolu silmək üçün onu yenidən seç.',footer:'Bir neçə rol seçə bilərsən; hər dəfə bir rol seç.',placeholder:'Rol seç...',noPerm:'Bu paneli tənzimləmək üçün **Rolları İdarə Et** icazən olmalıdır.',botPerm:'Mənə **Rolları İdarə Et** icazəsi lazımdır və ən yüksək rolum seçilə bilən rollardan yuxarı olmalıdır.',unsafe:'Bu rol idarə olunan və ya yüksək səlahiyyətli olduğu üçün özünə təyin edilə bilməz.',hierarchy:'Bu rolu idarə edə bilmirəm. Botun ən yüksək rolunu bu rolun üstünə qaldır.',added:'{role} artıq rol menyusunda mövcuddur.',updated:'{role} üçün menyu adı yeniləndi.',exists:'Bu rol artıq menyudadır.',removed:'{role} rol menyusundan silindi.',missing:'Bu rol özünə təyin edilə bilən rollar siyahısında yoxdur.',limit:'Paneldə ən çox {max} rol ola bilər.',none:'Hələ özünə təyin edilə bilən rol qurulmayıb.',nonePanel:'Əvvəl /roles add ilə ən azı bir təhlükəsiz rol əlavə et.',sent:'Rol paneli {channel} kanalında göndərildi və ya yeniləndi.',badColor:'Altı rəqəmli hex rəng yaz. Məsələn: #5865F2.',badChannel:'Mətn və ya elan kanalı seç.',unavailable:'Botun hazırda idarə edə biləcəyi rol yoxdur.',list:'Özünə təyin edilə bilən rollar',selectAdded:'{role} rolunu özünə əlavə etdin.',selectRemoved:'{role} rolunu özündən sildin.',selectUnavailable:'Bu rol artıq əlçatan deyil. Server administratoruna müraciət et.',selectFailed:'Rolunu dəyişə bilmədim. Rolları İdarə Et icazəmi və rol sıramı yoxla.'}
};
const t=(lang,key,vars={})=>String((TEXT[lang]||TEXT.en)[key]||TEXT.en[key]||key).replace(/\{(\w+)\}/g,(_,k)=>vars[k]??'{'+k+'}');
const getLang=async(G,gid)=>{try{const x=await G.get(gid,'language');return TEXT[x]?x:'en';}catch{return'en';}};
const owners=()=>String(Bun.env.OWNER_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);
const allowed=i=>owners().includes(i.user.id)||i.memberPermissions?.has(P.ManageRoles)||i.memberPermissions?.has(P.Administrator);
const safeRole=(role,me,gid)=>{
 if(!role||role.id===gid||role.managed||!me?.roles?.highest)return false;
 if(BLOCKED.some(k=>P[k]!=null&&role.permissions?.has(P[k])))return false;
 return role.comparePositionTo(me.roles.highest)<0;
};
const norm=x=>({channelId:x?.channel_id||null,messageId:x?.message_id||null,title:x?.title||null,description:x?.description||null,color:x?.color||'#5865F2',roles:Array.isArray(x?.roles)?x.roles.filter(r=>r&&typeof r.id==='string').slice(0,MAX_ROLES):[]});
const getCfg=async(G,gid)=>{const rows=await G.sql\`SELECT channel_id, message_id, title, description, color, roles FROM self_role_panels WHERE guild_id = \${gid}\`;return norm(rows[0]);};
const saveCfg=async(G,gid,c)=>{await G.sql\`INSERT INTO self_role_panels (guild_id,channel_id,message_id,title,description,color,roles,updated_at) VALUES (\${gid},\${c.channelId},\${c.messageId},\${c.title},\${c.description},\${c.color},\${JSON.stringify(c.roles)}::jsonb,now()) ON CONFLICT (guild_id) DO UPDATE SET channel_id=EXCLUDED.channel_id,message_id=EXCLUDED.message_id,title=EXCLUDED.title,description=EXCLUDED.description,color=EXCLUDED.color,roles=EXCLUDED.roles,updated_at=now()\`;};
const getRole=async(guild,id)=>guild.roles.cache.get(id)||await guild.roles.fetch(id).catch(()=>null);
const getMe=async(guild)=>guild.members.me||await guild.members.fetchMe();
const ephemeral=(content,extra={})=>({content,flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]},...extra});
async function buildPanel(G,guild,cfg,lang){
 const me=await getMe(guild),valid=[];
 for(const entry of cfg.roles){const role=await getRole(guild,entry.id);if(safeRole(role,me,guild.id))valid.push({entry,role});}
 const embed=new EmbedBuilder().setColor(parseInt(cfg.color.slice(1),16)||0x5865F2).setTitle(cfg.title||t(lang,'title')).setDescription(cfg.description||t(lang,'desc')).setFooter({text:t(lang,'footer')});
 const components=valid.length?[new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(CUSTOM_ID).setPlaceholder(t(lang,'placeholder')).setMinValues(1).setMaxValues(1).addOptions(valid.map(({entry,role})=>({label:String(entry.label||role.name).slice(0,100),value:role.id}))))]:[];
 return {payload:{embeds:[embed],components,allowedMentions:{parse:[]}},count:valid.length};
}
async function refresh(G,guild,cfg,lang){
 if(!cfg.channelId||!cfg.messageId)return;
 try{const channel=await guild.channels.fetch(cfg.channelId);const msg=await channel?.messages.fetch(cfg.messageId);if(msg){const p=await buildPanel(G,guild,cfg,lang);await msg.edit(p.payload);}}catch(e){console.error('[roles] panel refresh:',e?.message||e);}
}
export async function install(G){
 await G.sql\`CREATE TABLE IF NOT EXISTS self_role_panels (guild_id TEXT PRIMARY KEY,channel_id TEXT,message_id TEXT,title TEXT,description TEXT,color TEXT NOT NULL DEFAULT '#5865F2',roles JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())\`;
 const data=new SlashCommandBuilder().setName('roles').setDescription('Configure and publish a self-assignable role panel').setDefaultMemberPermissions(P.ManageRoles).setContexts(0)
 .addSubcommand(s=>s.setName('add').setDescription('Add a safe role to the self-role menu').addRoleOption(o=>o.setName('role').setDescription('Role members may choose').setRequired(true)).addStringOption(o=>o.setName('label').setDescription('Optional menu label').setMaxLength(100)))
 .addSubcommand(s=>s.setName('remove').setDescription('Remove a role from the self-role menu').addRoleOption(o=>o.setName('role').setDescription('Role to remove').setRequired(true)))
 .addSubcommand(s=>s.setName('list').setDescription('List self-assignable roles'))
 .addSubcommand(s=>s.setName('panel').setDescription('Post or edit the role panel').addChannelOption(o=>o.setName('channel').setDescription('Where to post the panel').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement)).addStringOption(o=>o.setName('title').setDescription('Panel title').setMaxLength(256)).addStringOption(o=>o.setName('description').setDescription('Panel instructions').setMaxLength(1000)).addStringOption(o=>o.setName('color').setDescription('Embed color, e.g. #5865F2').setMaxLength(7)));
 G.def({data,slashOnly:true,async execute(i){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const guild=i.guild;if(!guild)return i.editReply(ephemeral('This command can only be used in a server.'));
  const lang=await getLang(G,guild.id);if(!allowed(i))return i.editReply(ephemeral(t(lang,'noPerm')));
  const me=await getMe(guild);if(!me.permissions.has(P.ManageRoles))return i.editReply(ephemeral(t(lang,'botPerm')));
  const cfg=await getCfg(G,guild.id),action=i.options.getSubcommand(),role=i.options.getRole('role');
  if(action==='add'){
   if(!safeRole(role,me,guild.id)){const privileged=role?.managed||role?.id===guild.id||BLOCKED.some(k=>P[k]!=null&&role?.permissions?.has(P[k]));return i.editReply(ephemeral(t(lang,privileged?'unsafe':'hierarchy')));}
   const label=i.options.getString('label')?.trim()||null,old=cfg.roles.find(x=>x.id===role.id);
   if(!old&&cfg.roles.length>=MAX_ROLES)return i.editReply(ephemeral(t(lang,'limit',{max:MAX_ROLES})));
   if(old){if(label)old.label=label;}else cfg.roles.push({id:role.id,label});
   await saveCfg(G,guild.id,cfg);await refresh(G,guild,cfg,lang);
   return i.editReply(ephemeral(t(lang,old?(label?'updated':'exists'):'added',{role:'<@&'+role.id+'>'})));
  }
  if(action==='remove'){
   const n=cfg.roles.length;cfg.roles=cfg.roles.filter(x=>x.id!==role.id);if(n===cfg.roles.length)return i.editReply(ephemeral(t(lang,'missing')));
   await saveCfg(G,guild.id,cfg);await refresh(G,guild,cfg,lang);return i.editReply(ephemeral(t(lang,'removed',{role:'<@&'+role.id+'>'})));
  }
  if(action==='list'){
   if(!cfg.roles.length)return i.editReply(ephemeral(t(lang,'none')));
   const lines=cfg.roles.map(x=>'<@&'+x.id+'>'+(x.label?' — '+x.label:''));
   return i.editReply(ephemeral('',{embeds:[new EmbedBuilder().setTitle(t(lang,'list')).setDescription(lines.join('\n')).setColor(0x5865F2)]}));
  }
  if(action==='panel'){
   const color=i.options.getString('color');if(color&&!/^#?[0-9a-f]{6}$/i.test(color))return i.editReply(ephemeral(t(lang,'badColor')));
   if(!cfg.roles.length)return i.editReply(ephemeral(t(lang,'nonePanel')));
   const channel=i.options.getChannel('channel')||i.channel;
   if(!channel||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(channel.type))return i.editReply(ephemeral(t(lang,'badChannel')));
   const title=i.options.getString('title'),description=i.options.getString('description');
   if(title!==null)cfg.title=title.trim()||null;if(description!==null)cfg.description=description.trim()||null;if(color)cfg.color='#'+color.replace('#','').toUpperCase();
   const panel=await buildPanel(G,guild,cfg,lang);if(!panel.count)return i.editReply(ephemeral(t(lang,'unavailable')));
   let message=null;
   if(cfg.channelId&&cfg.messageId&&cfg.channelId===channel.id){try{message=await (await channel.messages.fetch(cfg.messageId)).edit(panel.payload);}catch{}}
   if(!message){message=await channel.send(panel.payload);if(cfg.channelId&&cfg.messageId){try{const oldCh=await guild.channels.fetch(cfg.channelId);const old=await oldCh.messages.fetch(cfg.messageId);await old.delete();}catch{}}}
   cfg.channelId=channel.id;cfg.messageId=message.id;await saveCfg(G,guild.id,cfg);
   return i.editReply(ephemeral(t(lang,'sent',{channel:'<#'+channel.id+'>'})));
  }
 }});
 G.client.on('interactionCreate',async i=>{
  if(!i.isStringSelectMenu?.()||i.customId!==CUSTOM_ID)return;
  try{
   await i.deferReply({flags:MessageFlags.Ephemeral});
   const lang=await getLang(G,i.guildId),cfg=await getCfg(G,i.guildId),id=i.values[0];
   if(!cfg.roles.some(x=>x.id===id))return i.editReply(ephemeral(t(lang,'selectUnavailable')));
   const role=await getRole(i.guild,id),me=await getMe(i.guild);
   if(!safeRole(role,me,i.guildId)){await refresh(G,i.guild,cfg,lang);return i.editReply(ephemeral(t(lang,'selectUnavailable')));}
   const member=i.member?.roles?.add?i.member:await i.guild.members.fetch(i.user.id);
   if(member.roles.cache.has(id)){await member.roles.remove(role,'Self-assignable role panel');return i.editReply(ephemeral(t(lang,'selectRemoved',{role:'<@&'+id+'>'})));}
   await member.roles.add(role,'Self-assignable role panel');return i.editReply(ephemeral(t(lang,'selectAdded',{role:'<@&'+id+'>'})));
  }catch(e){console.error('[roles] select failed:',e?.message||e);if(i.deferred)await i.editReply(ephemeral(t('en','selectFailed'))).catch(()=>{});}
 });
 return data;
}
