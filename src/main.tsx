import {Component, type ErrorInfo, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class AppErrorBoundary extends Component<{children: ReactNode}, {hasError: boolean}> {
  state = {hasError: false};

  static getDerivedStateFromError() {
    return {hasError: true};
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VITAMIN.LIVE storefront failed to render', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main role="alert" style={{minHeight: '100dvh', background: '#000', color: '#ededed', padding: '32px 20px', display: 'grid', placeContent: 'center', fontFamily: 'system-ui, sans-serif'}}>
          <section style={{width: 'min(100%, 360px)', border: '1px solid #444', padding: 24}}>
            <p style={{fontSize: 11, letterSpacing: '0.18em', color: '#999'}}>VITAMIN.LIVE</p>
            <h1 style={{fontSize: 22, margin: '12px 0'}}>Không thể tải giao diện</h1>
            <p style={{fontSize: 14, lineHeight: 1.6, color: '#aaa'}}>Ứng dụng gặp lỗi khi hiển thị. Tải lại trang để thử khởi động lại.</p>
            <button type="button" onClick={() => window.location.reload()} style={{marginTop: 20, width: '100%', minHeight: 44, background: '#fff', color: '#000', border: 0, fontWeight: 700}}>TẢI LẠI TRANG</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  document.body.textContent = 'Không tìm thấy vùng hiển thị ứng dụng. Vui lòng tải lại trang.';
} else {
  createRoot(rootElement).render(<AppErrorBoundary><App /></AppErrorBoundary>);
}
