import {FormEvent,useState} from 'react';
import {ArrowLeft,Mail,LockKeyhole} from 'lucide-react';
type Notice={kind:'info'|'error';text:string}|null;
export default function AuthApp(){
 const [mode,setMode]=useState<'login'|'register'>('login');
 const [email,setEmail]=useState(''),[password,setPassword]=useState('');
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState<Notice>(null);
 const submit=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setBusy(true);setNotice(null);
  try{
   const response=await fetch(mode==='login'?'/api/auth/login':'/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error==='account_exists'?'Email đã được đăng ký. Hãy đăng nhập.':data.error==='invalid_credentials'?'Email hoặc mật khẩu không chính xác.':data.error==='otp_disabled'?'OTP đã tạm ngưng.':data.message||'Không thể xác thực tài khoản.');
   window.location.assign('/');
  }catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Không thể xác thực tài khoản.'});}
  finally{setBusy(false);}
 };
 const oauth=(provider:'google'|'github')=>window.location.assign('/api/auth/'+provider);
 return <main className="auth-viewport min-h-[100svh] w-full bg-[#050505] text-[#f5f5f5]"><div className="auth-shell relative mx-auto flex min-h-[100svh] w-full max-w-[430px] flex-col overflow-x-hidden border-x border-white/[0.10] px-4 pb-[max(18px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))]"><div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(255,255,255,0.085),transparent_48%)]"/>
 <header className="relative z-10 flex h-11 items-center"><button type="button" onClick={()=>window.location.assign('/')} aria-label="Quay lại" className="flex h-11 w-11 -ml-2 items-center justify-center border border-transparent text-white/80"><ArrowLeft size={20}/></button></header>
 <section className="relative z-10 flex flex-1 flex-col pt-7"><div className="mb-8 text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center border border-white/25 bg-white/[0.06]"><span className="font-display text-[27px] font-bold tracking-[-0.08em] text-violet-200">V</span></div><p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-white/45">VITAMIN.LIVE</p><h1 className="font-display text-[25px] font-semibold tracking-[-0.04em] text-white">{mode==='login'?'Đăng nhập thành viên':'Tạo tài khoản thành viên'}</h1><p className="mt-2 text-[13px] text-white/45">Email và mật khẩu hoặc tài khoản OAuth</p></div>
 <form onSubmit={submit} className="space-y-4"><div><label htmlFor="auth-email" className="mb-2 block text-[13px] font-medium text-white/75">Email / Gmail</label><div className="flex h-12 items-center gap-3 border border-white/20 bg-white/[0.045] px-3"><Mail size={17} className="text-white/40"/><input id="auth-email" required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@gmail.com" className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/25"/></div></div>
 <div><label htmlFor="auth-password" className="mb-2 block text-[13px] font-medium text-white/75">Mật khẩu</label><div className="flex h-12 items-center gap-3 border border-white/20 bg-white/[0.045] px-3"><LockKeyhole size={17} className="text-white/40"/><input id="auth-password" required type="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={10} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Tối thiểu 10 ký tự" className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/25"/></div></div>
 <button type="submit" disabled={busy} className="flex h-12 w-full items-center justify-center border border-white bg-white px-4 text-[13px] font-bold tracking-[0.12em] text-black disabled:opacity-50">{busy?'ĐANG XỬ LÝ...':mode==='login'?'ĐĂNG NHẬP':'TẠO TÀI KHOẢN'}</button></form>
 <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.2em] text-white/30"><span className="h-px flex-1 bg-white/15"/>Hoặc tiếp tục với<span className="h-px flex-1 bg-white/15"/></div>
 <div className="grid grid-cols-2 gap-3"><button type="button" onClick={()=>oauth('google')} className="h-12 border border-white/20 text-[13px] text-white">Google</button><button type="button" onClick={()=>oauth('github')} className="h-12 border border-white/20 text-[13px] text-white">GitHub</button></div>
 <button type="button" onClick={()=>{setMode(mode==='login'?'register':'login');setNotice(null);}} className="mt-5 h-11 w-full border border-white/15 text-[13px] text-white/65">{mode==='login'?'Chưa có tài khoản? Đăng ký':'Đã có tài khoản? Đăng nhập'}</button>
 {notice&&<div role="status" aria-live="polite" className="mt-5 border border-rose-400/35 bg-rose-400/[0.08] px-3 py-3 text-[12px] leading-5 text-rose-200">{notice.text}</div>}
 <div className="mt-auto pt-8 text-center text-[11px] leading-5 text-white/35">OTP đã tạm ngưng. Đăng nhập thành viên và quản trị viên sử dụng hệ thống phiên độc lập.</div></section><footer className="relative z-10 flex h-7 shrink-0 items-end justify-center pb-1"><span className="h-[4px] w-[108px] bg-white/75"/></footer></div></main>;
}
