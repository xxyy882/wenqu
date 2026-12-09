import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Button } from '../components/Button';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="page not-found">
      <div className="not-found-mark"><Compass size={34} /></div>
      <p className="eyebrow">404</p>
      <h1>这条支流还没有水。</h1>
      <p>页面可能已经移动，或者链接写错了。回到今日，继续从源头开始。</p>
      <div className="empty-actions">
        <Button variant="primary" icon={<ArrowLeft size={16} />} onClick={() => navigate('/today')}>回到今日</Button>
        <Button variant="secondary" onClick={() => navigate('/library')}>打开资料库</Button>
      </div>
    </div>
  );
}
