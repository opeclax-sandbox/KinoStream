import {Compass} from 'lucide-react';
import {CATEGORY_OPTIONS, type MediaCategory} from '../utils/mediaCatalog';

type CategoryEntry = {label: string; query: string; number?: string};

const numbered: CategoryEntry[] = [
  {number:'01',label:'Diễn viên',query:'Diễn viên'},
  {number:'02',label:'Thể loại',query:'Thể loại'},
  {number:'03',label:'Việt Nam',query:'Việt Nam'},
  {number:'04',label:'Vietsub',query:'Vietsub'},
  {number:'05',label:'Trung Quốc',query:'Trung Quốc'},
  {number:'06',label:'Âu - Mỹ',query:'Âu - Mỹ'},
  {number:'07',label:'Không Che',query:'Không Che'},
  {number:'08',label:'JAV HD',query:'JAV HD'},
  {number:'09',label:'Gái Xinh',query:'Gái Xinh'},
  {number:'10',label:'Nghiệp Dư',query:'Nghiệp Dư'},
  {number:'11',label:'Xvideos',query:'Xvideos'},
  {number:'12',label:'Xnxx',query:'Xnxx'},
];

const libraries: CategoryEntry[] = [
  {label:'ภาษาไทย',query:'ภาษาไทย'},
  {label:'VIEXX',query:'VIEXX'},
  {label:'Porn Ranger',query:'Porn Ranger'},
  {label:'Theporndude',query:'Theporndude'},
  {label:'ThemphoTV',query:'ThemphoTV'},
  {label:'JAV',query:'JAV'},
  {label:'JAV HAY',query:'JAV HAY'},
  {label:'PornMate',query:'PornMate'},
  {label:'PornLinks',query:'PornLinks'},
  {label:'BuomTV · Danh sách diễn viên ↗',query:'BuomTV'},
];

const collections: CategoryEntry[] = [
  {label:'Clip người lớn Việt Nam',query:'Clip người lớn Việt Nam'},
  {label:'Clip người lớn Trung Quốc',query:'Clip người lớn Trung Quốc'},
  {label:'Clip người lớn châu Âu',query:'Clip người lớn châu Âu'},
  {label:'FC2 PPV',query:'FC2 PPV'},
  {label:'Clip người lớn Hàn Quốc',query:'Clip người lớn Hàn Quốc'},
  {label:'Clip người lớn Thái Lan',query:'Clip người lớn Thái Lan'},
  {label:'Sweetie Fox',query:'Sweetie Fox'},
  {label:'Nội dung không che',query:'Nội dung không che'},
  {label:'Phim người lớn',query:'Phim người lớn'},
  {label:'Phim người lớn – Vú to',query:'Phim người lớn – Vú to'},
  {label:'Phim người lớn – Sex tập thể',query:'Phim người lớn – Sex tập thể'},
  {label:'Phim người lớn Việt Nam',query:'Phim người lớn Việt Nam'},
  {label:'Phim người lớn Trung Quốc',query:'Phim người lớn Trung Quốc'},
  {label:'Bộ sưu tập phim người lớn',query:'Bộ sưu tập phim người lớn'},
  {label:'MILF – Phụ nữ trưởng thành',query:'MILF'},
  {label:'Gái xinh trưởng thành',query:'Gái xinh trưởng thành'},
  {label:'JAV Vietsub',query:'JAV Vietsub'},
  {label:'Cosplay người lớn',query:'Cosplay người lớn'},
  {label:'Nữ diễn viên nổi bật',query:'Nữ diễn viên nổi bật'},
];

export function DiscoveryCategoryHub({onSelect, selectedCategory = 'all', onSelectCategory}: {onSelect: (term: string) => void; selectedCategory?: MediaCategory; onSelectCategory: (category: MediaCategory) => void}) {
  return (
    <section aria-label="Khám phá danh mục" className="space-y-5 border-y border-white/10 py-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">DISCOVER</p>
          <h2 className="mt-1 font-display text-xl font-bold tracking-wide text-white">TẤT CẢ</h2>
        </div>
        <button type="button" onClick={() => onSelect('')} className="min-h-[36px] border border-white/20 px-3 text-[11px] font-semibold text-white">XEM TẤT CẢ</button>
      </div>

      <div className="space-y-2">
        <h3 className="font-mono text-[10px] font-semibold tracking-[0.18em] text-zinc-400">CHỦ ĐỀ DISCOVER</h3>
        <div className="grid grid-cols-3 gap-2">
          {CATEGORY_OPTIONS.map((entry) => <button key={entry.id} type="button" aria-pressed={selectedCategory === entry.id} onClick={() => onSelectCategory(entry.id)} className={`min-h-[42px] border px-2 text-[10px] font-semibold tracking-wide transition-colors ${selectedCategory === entry.id ? 'border-white bg-white text-black' : 'border-white/15 text-zinc-300 hover:border-white/45'}`}>{entry.id === 'all' ? 'TẤT CẢ' : entry.label.toUpperCase()}</button>)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {numbered.map((entry) => (
          <button key={entry.number} type="button" onClick={() => onSelect(entry.query)} className="group min-h-[88px] border border-white/15 bg-white/[0.025] p-3 text-left transition-colors hover:border-white/45 hover:bg-white/[0.06]">
            <span className="font-mono text-[10px] tracking-widest text-zinc-500">{entry.number}</span>
            <span className="mt-2 block text-sm font-semibold text-white">{entry.label}</span>
            <span className="mt-2 flex items-center gap-1 text-[9px] font-semibold tracking-[0.12em] text-zinc-400 group-hover:text-white">KHÁM PHÁ DANH MỤC <Compass className="h-3 w-3"/></span>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="font-mono text-[10px] font-semibold tracking-[0.18em] text-zinc-400">THƯ VIỆN & NGUỒN</h3>
        <div className="grid grid-cols-2 gap-2">
          {libraries.map((entry) => (
            <button key={entry.label} type="button" onClick={() => onSelect(entry.query)} className="min-h-[42px] border border-white/12 px-3 text-left text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white">{entry.label}</button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="font-mono text-[10px] font-semibold tracking-[0.18em] text-zinc-400">BỘ SƯU TẬP</h3>
        <div className="grid grid-cols-2 gap-2">
          {collections.map((entry) => (
            <button key={entry.label} type="button" onClick={() => onSelect(entry.query)} className="min-h-[42px] border border-white/12 px-3 text-left text-xs leading-5 text-zinc-200 hover:border-white/40 hover:text-white">{entry.label}</button>
          ))}
        </div>
      </div>
    </section>
  );
}
