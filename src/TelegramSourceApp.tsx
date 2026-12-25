import {useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,RefreshCw,Plus,ShieldCheck,Video,ExternalLink} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {SpeedInsights} from '@vercel/speed-insights/react';

type Source={id:string;label:string;source_type:string;telegram_peer_ref:string;ingest_mode:string;enabled:number;status:string;last_seen_at?:string|null};
type Media={id:string;title:string;source_label:string;ingest_status:string;moderation_status:string;rights_status:string;playback_url?:string|null;telegram_post_url?:string|null;caption_text?:string;message_date?:string|null;release_year?:number|null;thumbnail_url?:string|null};
type Asset={id:string;telegram_post_url:string;caption_text:string;message_date?:string|null;thumbnail_url?:string|null;source_label:string};
const api=async(path:string,init:RequestInit={})=>{const response=await fetch(path,{...init,credentials:'same-origin',headers:{'content-type':'application/json',...(init.headers||{})}});const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||('HTTP '+response.status));return payload;};

export default function TelegramSourceApp(){
 const [sources,setSources]=useState<Source[]>([]),[media,setMedia]=useState<Media[]>([]),[assets,setAssets]=useState<Asset[]>([]);
 const [importing,setImporting]=useState(false),[importProgress,setImportProgress]=useState('');
 const [label,setLabel]=useState(''),[peer,setPeer]=useState(''),[connectorRef,setConnectorRef]=useState('default'),[sourceType,setSourceType]=useState('channel');
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false),[authenticated,setAuthenticated]=useState(false),[adminPassword,setAdminPassword]=useState('');
 const reload=async()=>{setLoading(true);setError('');try{const [s,m,a]=await Promise.all([api('/api/telegram/sources'),api('/api/telegram/media'),api('/api/telegram/history/assets')]);setSources(s.items||[]);setMedia(m.items||[]);setAssets(a.items||[]);}catch(e){setError(e instanceof Error?e.message:'Không thể tải dữ liệu.');}finally{setLoading(false);}};
 useEffect(()=>{fetch('/api/session',{credentials:'same-origin'}).then(r=>r.json()).then(payload=>{const ok=Boolean(payload.authenticated);setAuthenticated(ok);if(ok)void reload();}).catch(()=>setAuthenticated(false));},[]);
 const login=async(e:FormEvent)=>{e.preventDefault();setError('');try{const response=await fetch('/api/session/login',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({password:adminPassword})});const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||('HTTP '+response.status));setAuthenticated(true);setAdminPassword('');setNotice('Đã xác thực phiên quản trị.');await reload();}catch(e){setError(e instanceof Error?e.message:'Đăng nhập thất bại.');}};
 const addSource=async(e:FormEvent)=>{e.preventDefault();try{await api('/api/telegram/sources',{method:'POST',body:JSON.stringify({label,telegramPeerRef:peer,connectorRef,sourceType,ingestMode:'library'})});setLabel('');setPeer('');setNotice('Đã tạo nguồn ở trạng thái tắt. Cần cài connector và bật nguồn sau khi kiểm tra quyền truy cập.');await reload();}catch(e){setError(e instanceof Error?e.message:'Không tạo được nguồn.');}};
 const importHistory=async()=>{
  if(!authenticated||importing)return;
  setImporting(true);setError('');setNotice('');setImportProgress('Đang tải danh mục Telegram…');
  try{
   const loadFiles=async(prefix:string,count:number)=>{
    const results=await Promise.all(Array.from({length:count},async(_,index)=>{
     const name=prefix+'-'+String(index+1).padStart(2,'0')+'.json';
     const response=await fetch('/telegram-import/'+name,{cache:'no-store'});
     if(!response.ok)throw new Error('Thiếu tệp danh mục '+name);
     return response.json();
    }));
    return results.flat() as Array<Record<string,unknown>>;
   };
   const loaded=await Promise.all([loadFiles('hcclip-videos',11),loadFiles('hcclip-photos',6)]);
   const videos=loaded[0],photos=loaded[1];
   let videoDone=0,photoDone=0;
   for(let i=0;i<videos.length;i+=100){
    const result=await api('/api/telegram/history/import',{method:'POST',body:JSON.stringify({channel:'hcclip',items:videos.slice(i,i+100)})});
    videoDone+=Number(result.processedVideos||0);
    setImportProgress('Đã nhập '+videoDone+'/'+videos.length+' video');
    if(i+100<videos.length)await new Promise(resolve=>setTimeout(resolve,750));
   }
   for(let i=0;i<photos.length;i+=100){
    const result=await api('/api/telegram/history/import',{method:'POST',body:JSON.stringify({channel:'hcclip',photos:photos.slice(i,i+100)})});
    photoDone+=Number(result.processedPhotos||0);
    setImportProgress('Đã nhập '+videoDone+'/'+videos.length+' video · '+photoDone+'/'+photos.length+' ảnh');
    if(i+100<photos.length)await new Promise(resolve=>setTimeout(resolve,750));
   }
   await reload();
   setNotice('Đã nhập '+videoDone+' video và '+photoDone+' liên kết ảnh. Tất cả vẫn ở trạng thái chờ xác minh; không tạo URL phát và không xuất bản.');
   setImportProgress('');
  }catch(e){setError(e instanceof Error?e.message:'Không thể nhập lịch sử Telegram.');}
  finally{setImporting(false);}
 };
 const patch=async(path:string,body:unknown)=>{try{await api(path,{method:'PATCH',body:JSON.stringify(body)});await reload();}catch(e){setError(e instanceof Error?e.message:'Cập nhật thất bại.');}};
 return <main className="min-h-dvh bg-black text-zinc-100"><div className="mx-auto min-h-dvh w-full max-w-[520px] border-x border-white/10 px-4 pb-12">
 <header className="sticky top-0 z-20 -mx-4 flex items-center justify-between border-b border-white/10 bg-black/95 px-4 py-3"><a href="/admin.html" className="flex items-center gap-2 text-sm text-zinc-300"><ArrowLeft size={16}/> Quản trị</a><div className="flex items-center gap-2 text-sm font-semibold"><Video size={16}/> TELEGRAM VIDEO SOURCES</div><button onClick={()=>void reload()} className="border border-white/20 p-2" aria-label="Làm mới"><RefreshCw size={16}/></button></header>
 <section className="space-y-2 py-5"><p className="text-xs uppercase tracking-[.2em] text-zinc-500">VIDEO LIBRARY / INGEST CONTROL</p><h1 className="text-2xl font-semibold">Telegram Video Source</h1><p className="text-sm leading-6 text-zinc-400">Quản lý nguồn Telegram và thư viện video. Nguồn mới mặc định tắt.</p></section>
 {error&&<div className="mb-4 border border-red-500/40 bg-red-950/30 p-3 text-sm text-red-200">{error}{error==='unauthorized'&&<p className="mt-2"><a className="underline" href="/admin.html">Đăng nhập tại trang quản trị</a>, sau đó quay lại đây.</p>}</div>}
 {!authenticated&&<section className="mb-4 space-y-3 border border-white/20 p-3"><div><h2 className="font-semibold">Xác thực quản trị</h2><p className="mt-1 text-xs text-zinc-500">Dùng mật khẩu quản trị của Preview Worker. Không dùng Telegram bot token tại đây.</p></div><form onSubmit={login} className="flex gap-2"><input type="password" required value={adminPassword} onChange={e=>setAdminPassword(e.target.value)} placeholder="Mật khẩu quản trị" autoComplete="current-password" className="h-11 min-w-0 flex-1 border border-white/15 bg-transparent px-3 text-sm"/><button className="border border-white bg-white px-4 text-sm font-semibold text-black">Đăng nhập</button></form></section>}
 {notice&&<div className="mb-4 border border-emerald-500/30 p-3 text-sm text-emerald-200">{notice}</div>}
 <section className="space-y-3 border border-white/15 p-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Nguồn Telegram</h2><span className="text-xs text-zinc-500">{sources.length} nguồn</span></div>
 <form onSubmit={addSource} className="grid grid-cols-1 gap-2"><input required value={label} onChange={e=>setLabel(e.target.value)} placeholder="Tên nguồn" className="h-11 border border-white/15 bg-transparent px-3 text-sm outline-none"/><input required value={peer} onChange={e=>setPeer(e.target.value)} placeholder="@channel hoặc peer ID" className="h-11 border border-white/15 bg-transparent px-3 text-sm outline-none"/><input value={connectorRef} onChange={e=>setConnectorRef(e.target.value)} placeholder="Connector account key (ví dụ: primary)" className="h-11 border border-white/15 bg-transparent px-3 text-sm outline-none"/>
 <select value={sourceType} onChange={e=>setSourceType(e.target.value)} className="h-11 w-full border border-white/15 bg-black px-2 text-sm"><option value="channel">Channel</option><option value="group">Group</option><option value="account">Account</option><option value="bot">Bot</option></select><button className="flex h-11 items-center justify-center gap-2 bg-white text-black text-sm font-semibold"><Plus size={16}/> Thêm nguồn (mặc định tắt)</button></form>
 <div className="divide-y divide-white/10">{sources.map(s=><article key={s.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{s.label}</p><p className="truncate text-xs text-zinc-500">{s.source_type} · {s.telegram_peer_ref} · {s.ingest_mode} · {s.status}</p></div><button onClick={()=>void patch('/api/telegram/sources/'+s.id,{enabled:!s.enabled})} className="shrink-0 border border-white/20 px-3 py-2 text-xs">{s.enabled?'Tắt nguồn':'Bật nguồn'}</button></article>)}</div>
 </section>
 <section className="mt-4 space-y-3 border border-white/15 p-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Nhập lịch sử Telegram</h2><span className="text-xs text-zinc-500">HC.CLIP</span></div><p className="text-sm leading-6 text-zinc-400">Nhập 1.020 bài video và 547 liên kết bài ảnh từ danh mục đã quét. Ảnh chỉ là ứng viên tham chiếu; không tự gán ảnh cho video khi chưa xác định đúng bài.</p><button type="button" disabled={!authenticated||importing} onClick={()=>void importHistory()} className="flex h-11 w-full items-center justify-center gap-2 border border-white bg-white text-sm font-semibold text-black disabled:opacity-40">{importing?'Đang nhập…':'Nhập lịch sử @hcclip'}</button>{importProgress&&<p className="text-xs text-zinc-400">{importProgress}</p>}<p className="text-xs leading-5 text-zinc-500">Nhập lặp lại an toàn theo mã bài đăng. Không tải media, không tạo playback URL, quyền phân phối và kiểm duyệt vẫn là pending.</p></section>
 <section className="mt-4 space-y-3 border border-white/15 p-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Kho video / kiểm duyệt</h2><span className="text-xs text-zinc-500">{media.length} mục</span></div>{media.length===0?<p className="text-sm text-zinc-500">Chưa nhận video từ connector.</p>:media.map(m=><article key={m.id} className="space-y-2 border-t border-white/10 py-3"><div className="flex items-start gap-3">{m.thumbnail_url?<img src={m.thumbnail_url} alt="" loading="lazy" className="h-20 w-14 shrink-0 border border-white/15 object-cover"/>:<div className="flex h-20 w-14 shrink-0 items-center justify-center border border-white/15 text-zinc-500"><Video size={20}/></div>}<div className="min-w-0 flex-1"><p className="text-sm font-medium">{m.title}</p><p className="text-xs text-zinc-500">{m.source_label} · {m.message_date||m.ingest_status}{m.release_year?' · '+m.release_year:''}</p><p className="mt-1 text-xs text-amber-300">Kiểm duyệt: {m.moderation_status} · Quyền: {m.rights_status} · Phát: {m.playback_url?'có nguồn':'chưa có nguồn'}</p>{m.caption_text&&<p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-zinc-400">{m.caption_text}</p>}{m.telegram_post_url&&<a href={m.telegram_post_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs underline">Mở bài Telegram <ExternalLink size={12}/></a>}</div></div><button onClick={()=>void patch('/api/telegram/media/'+m.id+'/review',{moderationStatus:'blocked',rightsStatus:'rejected'})} className="w-full border border-red-500/40 py-2 text-xs">Chặn mục này</button></article>)}</section>
 <section className="mt-4 space-y-3 border border-white/15 p-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Ảnh bài đăng ứng viên</h2><span className="text-xs text-zinc-500">{assets.length} liên kết</span></div>{assets.length===0?<p className="text-sm text-zinc-500">Chưa có ảnh tham chiếu. Ảnh gốc chưa được connector cung cấp.</p>:assets.map(a=><article key={a.id} className="flex items-start justify-between gap-3 border-t border-white/10 py-3"><div className="min-w-0"><p className="text-xs text-zinc-400">{a.source_label} · {a.message_date||'Ngày chưa rõ'}</p><p className="mt-1 line-clamp-2 text-sm">{a.caption_text||'Bài ảnh Telegram #'+a.telegram_post_url.split('/').pop()}</p><a href={a.telegram_post_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs underline">Mở ảnh gốc trên Telegram <ExternalLink size={12}/></a></div></article>)}</section>
 
 <footer className="flex items-center justify-between py-5 text-xs text-zinc-600"><span>{loading?'Đang tải…':'Preview control plane'}</span><a href="https://github.com/opeclax-sandbox/KinoStream/tree/feature/telegram-video-source" className="flex items-center gap-1">Source <ExternalLink size={12}/></a></footer>
 </div><Analytics /><SpeedInsights /></main>;
}
