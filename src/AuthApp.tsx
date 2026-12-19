import {FormEvent, useState} from 'react';
import {ArrowLeft, Eye, EyeOff, LockKeyhole, Mail} from 'lucide-react';

type AuthNotice = {kind: 'info' | 'error'; text: string} | null;

export default function AuthApp() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [notice, setNotice] = useState<AuthNotice>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setNotice({kind: 'error', text: 'Vui lòng nhập email và mật khẩu.'});
      return;
    }
    setNotice({kind: 'info', text: 'Giao diện đã sẵn sàng. Cần kết nối dịch vụ xác thực trước khi đăng nhập thật.'});
  };

  const handleOAuth = (provider: 'Google' | 'GitHub') => {
    setNotice({kind: 'info', text: provider + ' OAuth chưa được cấu hình trong môi trường Preview.'});
  };

  return (
    <main className="auth-viewport min-h-[100svh] w-full bg-[#050505] text-[#f5f5f5]">
      <div className="auth-shell relative mx-auto flex min-h-[100svh] w-full max-w-[430px] flex-col overflow-x-hidden border-x border-white/[0.10] px-4 pb-[max(18px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(255,255,255,0.085),transparent_48%)]" />

        <header className="relative z-10 flex h-11 items-center">
          <button type="button" onClick={() => window.location.assign('/')} aria-label="Quay lại trang chủ" className="flex h-11 w-11 -ml-2 items-center justify-center border border-transparent text-white/80 transition hover:border-white/20 hover:bg-white/[0.05]">
            <ArrowLeft size={20} strokeWidth={1.8} />
          </button>
        </header>

        <section className="relative z-10 flex flex-1 flex-col pt-7">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center border border-white/25 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
              <span className="font-display text-[27px] font-bold tracking-[-0.08em] text-violet-200">V</span>
            </div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-white/45">VITAMIN.LIVE</p>
            <h1 className="font-display text-[25px] font-semibold tracking-[-0.04em] text-white">Đăng nhập tài khoản</h1>
            <p className="mt-2 text-[13px] text-white/45">Tiếp tục hành trình giải trí của bạn</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label htmlFor="auth-email" className="mb-2 block text-[13px] font-medium text-white/75">Email / Gmail</label>
              <div className="flex h-12 items-center gap-3 border border-white/20 bg-white/[0.045] px-3 transition focus-within:border-white/60 focus-within:bg-white/[0.07]">
                <Mail size={17} className="shrink-0 text-white/40" />
                <input id="auth-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nhap_gmail@gmail.com" className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/25" />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-2 block text-[13px] font-medium text-white/75">Mật khẩu</label>
              <div className="flex h-12 items-center gap-3 border border-white/20 bg-white/[0.045] px-3 transition focus-within:border-white/60 focus-within:bg-white/[0.07]">
                <LockKeyhole size={17} className="shrink-0 text-white/40" />
                <input id="auth-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Nhập mật khẩu" className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/25" />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="flex h-10 w-10 shrink-0 items-center justify-center text-white/55 hover:text-white">
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="flex min-h-8 items-center justify-between gap-3 text-[13px]">
              <label className="flex cursor-pointer items-center gap-2 text-white/65">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="h-4 w-4 accent-white" />
                Ghi nhớ
              </label>
              <button type="button" onClick={() => setNotice({kind: 'info', text: 'Chức năng khôi phục mật khẩu sẽ hoạt động sau khi cấu hình dịch vụ Auth.'})} className="min-h-9 text-white/75 underline decoration-white/25 underline-offset-4 hover:text-white">Quên mật khẩu?</button>
            </div>

            <button type="submit" className="flex h-12 w-full items-center justify-center border border-white bg-white px-4 text-[13px] font-bold tracking-[0.12em] text-black transition hover:bg-white/90 active:scale-[0.99]">ĐĂNG NHẬP</button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-white/15" />
            <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/40">Hoặc tiếp tục với</span>
            <span className="h-px flex-1 bg-white/15" />
          </div>

          <div className="space-y-3">
            <button type="button" onClick={() => handleOAuth('Google')} className="flex h-12 w-full items-center justify-center gap-3 border border-white/20 bg-white/[0.035] text-[14px] font-medium text-white/85 transition hover:border-white/45 hover:bg-white/[0.07]">
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="" aria-hidden="true" width="22" height="22" className="h-[22px] w-[22px] object-contain" />
              Tiếp tục với Google
            </button>
            <button type="button" onClick={() => handleOAuth('GitHub')} className="flex h-12 w-full items-center justify-center gap-3 border border-white/20 bg-white/[0.035] text-[14px] font-medium text-white/85 transition hover:border-white/45 hover:bg-white/[0.07]">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" className="h-6 w-6 shrink-0 fill-current text-white" focusable="false"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.043-1.61-4.043-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.73.083-.73 1.205.085 1.84 1.237 1.84 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.776.418-1.305.762-1.605-2.665-.304-5.467-1.333-5.467-5.931 0-1.31.468-2.381 1.236-3.221-.124-.303-.536-1.524.117-3.176 0 0 1.008-.322 3.301 1.23a11.5 11.5 0 0 1 6.004 0c2.292-1.552 3.298-1.23 3.298-1.23.655 1.652.243 2.873.12 3.176.77.84 1.235 1.911 1.235 3.221 0 4.61-2.807 5.624-5.48 5.921.43.372.814 1.102.814 2.222 0 1.606-.015 2.898-.015 3.293 0 .322.216.694.825.576C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
              Tiếp tục với GitHub
            </button>
          </div>

          {notice && (
            <div role="status" aria-live="polite" className={`mt-5 border px-3 py-3 text-[12px] leading-5 ${notice.kind === 'error' ? 'border-rose-400/35 bg-rose-400/[0.08] text-rose-200' : 'border-white/20 bg-white/[0.05] text-white/70'}`}>
              {notice.text}
            </div>
          )}

          <div className="mt-auto pt-8 text-center text-[13px] text-white/50">
            Chưa có tài khoản?{' '}
            <button type="button" onClick={() => setNotice({kind: 'info', text: 'Chức năng đăng ký sẽ được bật khi dịch vụ Auth được cấu hình.'})} className="font-semibold text-white underline decoration-white/30 underline-offset-4">Đăng ký</button>
          </div>
        </section>

        <footer className="relative z-10 flex h-7 shrink-0 items-end justify-center pb-1" aria-label="Thanh điều hướng iPhone">
          <span className="h-[4px] w-[108px] bg-white/75" />
        </footer>
      </div>
    </main>
  );
}
