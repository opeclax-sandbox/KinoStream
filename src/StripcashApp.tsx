import {ArrowLeft, BarChart3, ExternalLink, Globe2, KeyRound, Link2, PlayCircle, Radio, ShieldCheck, Sparkles} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {SpeedInsights} from '@vercel/speed-insights/react';

const modules = [
  {icon: Radio, title: 'Stripcash Live', description: 'Khu vực danh sách model trực tuyến và bộ lọc. Dữ liệu thật sẽ chỉ xuất hiện sau khi được cấp Models API.', status: 'Chờ Models API'},
  {icon: PlayCircle, title: 'Official Player', description: 'Điểm tích hợp trình phát chính thức của Stripcash. Không sử dụng luồng HLS cũ hoặc URL tự suy đoán.', status: 'Chờ quyền Player'},
  {icon: BarChart3, title: 'Affiliate Analytics', description: 'Tổng hợp click, đăng ký, chuyển đổi và doanh thu từ Statistics API khi có khóa truy cập.', status: 'Chờ Statistics API'},
  {icon: Link2, title: 'Campaigns & Creatives', description: 'Không gian quản lý chiến dịch, tracking link, sub-ID và creative theo tài liệu được cấp.', status: 'Chờ tài liệu API'},
  {icon: Globe2, title: 'VITAMIN.LIVE White-label', description: 'Cấu hình thương hiệu và tên miền riêng. Chỉ bật sau khi Stripcash xác nhận đủ điều kiện.', status: 'Chờ phê duyệt'},
];

function ModuleCard({item}: {item: (typeof modules)[number]}) {
  const Icon = item.icon;
  return <article className="vercel-card border border-white/[0.14] p-3.5 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-white"><Icon className="h-4 w-4"/><h2 className="text-sm font-semibold">{item.title}</h2></div>
      <span className="border border-amber-400/30 px-2 py-1 text-[10px] text-amber-200 whitespace-nowrap">{item.status}</span>
    </div>
    <p className="text-xs leading-relaxed text-zinc-400">{item.description}</p>
  </article>;
}

export default function StripcashApp() {
  return <div className="min-h-dvh bg-black text-[#EDEDED]">
    <div className="mx-auto min-h-dvh w-full max-w-[420px] border-x border-white/[0.12] bg-black pb-12">
      <header className="vercel-bar sticky top-0 z-30 border-b border-white/[0.12]">
        <div className="flex h-12 items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2 min-w-0"><Sparkles className="h-4 w-4 text-white"/><span className="font-display text-base font-bold text-white">Stripcash Hub</span></div>
          <a href="/admin.html" className="inline-flex min-h-[34px] items-center gap-1.5 border border-white/[0.16] px-2.5 py-1 text-xs text-zinc-200"><ArrowLeft className="h-3.5 w-3.5"/>Quản trị</a>
        </div>
      </header>
      <main className="space-y-4 px-4 pt-4">
        <section className="space-y-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">VITAMIN.LIVE / Integrations</p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Stripcash Control Center</h1>
          <p className="text-sm leading-relaxed text-zinc-400">Bảng điều khiển tích hợp. Các module đã được dựng khung; kết nối dữ liệu thật đang tắt vì tài khoản chưa có API key và quyền truy cập.</p>
        </section>
        <section className="vercel-gloss border border-amber-400/30 p-3.5 space-y-2" aria-label="Trạng thái kết nối">
          <div className="flex items-center gap-2 text-amber-200"><KeyRound className="h-4 w-4"/><span className="text-sm font-semibold">Chưa kết nối Stripcash API</span></div>
          <p className="text-xs leading-relaxed text-zinc-300">Không có token nào được tạo hoặc lưu trong trình duyệt. Không hiển thị số liệu giả, model giả hoặc trạng thái kết nối giả.</p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="border border-white/[0.12] bg-black/50 p-2"><p className="text-[10px] text-zinc-500">Models API</p><p className="text-xs text-amber-200">Chưa cấp quyền</p></div>
            <div className="border border-white/[0.12] bg-black/50 p-2"><p className="text-[10px] text-zinc-500">Statistics API</p><p className="text-xs text-amber-200">Chưa cấp key</p></div>
            <div className="border border-white/[0.12] bg-black/50 p-2"><p className="text-[10px] text-zinc-500">Official Player</p><p className="text-xs text-amber-200">Chờ quyền truy cập</p></div>
            <div className="border border-white/[0.12] bg-black/50 p-2"><p className="text-[10px] text-zinc-500">White-label</p><p className="text-xs text-amber-200">Chưa phê duyệt</p></div>
          </div>
        </section>
        <section className="space-y-2" aria-label="Các module tích hợp">
          <div className="flex items-center justify-between"><h2 className="font-display text-base font-semibold text-white">Integration modules</h2><span className="font-mono text-[10px] text-zinc-500">5 MODULES</span></div>
          {modules.map((item) => <ModuleCard key={item.title} item={item}/>)}
        </section>
        <section className="border border-white/[0.14] p-3.5 space-y-3">
          <div className="flex items-center gap-2 text-white"><ShieldCheck className="h-4 w-4"/><h2 className="text-sm font-semibold">Quy tắc bảo vệ</h2></div>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-400">
            <li>Không nhúng API token vào mã frontend hoặc localStorage.</li>
            <li>Tôn trọng cờ riêng tư, trạng thái xóa và điều kiện hiển thị từ Stripcash.</li>
            <li>Chỉ tích hợp Official Player theo hướng dẫn aggregator được cấp.</li>
            <li>Không tự động xuất bản dữ liệu model vào danh mục VITAMIN.LIVE hiện tại.</li>
            <li>Giữ nguyên VOD, M3U và hàng đợi kiểm duyệt hiện có.</li>
          </ul>
        </section>
        <a href="https://stripcash.com/documentation/api/?tab=models_api_for_aggregators" target="_blank" rel="noreferrer" className="flex min-h-[42px] items-center justify-center gap-2 border border-white/[0.2] px-3 text-xs font-semibold text-white hover:border-white/50">Tài liệu API Stripcash <ExternalLink className="h-3.5 w-3.5"/></a>
        <p className="text-center font-mono text-[10px] text-zinc-600">UI SCAFFOLD ONLY · NO LIVE API CONNECTION</p>
      </main>
    </div>
    <Analytics />
    <SpeedInsights />
  </div>;
}
