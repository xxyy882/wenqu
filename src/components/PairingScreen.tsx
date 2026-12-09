import { useState } from 'react';
import { ArrowRight, KeyRound, Laptop, ShieldCheck, Wifi } from 'lucide-react';
import { Button } from './Button';
import { setServerToken } from '../lib/server';

export function PairingScreen() {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const pair = async () => {
    const value = token.trim();
    if (!value) return;
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/info', { headers: { 'X-Wenqu-Token': value } });
      if (!response.ok) throw new Error('配对码不正确，或已经过期。');
      setServerToken(value);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法配对。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pairing-screen">
      <div className="pairing-card">
        <div className="pairing-brand">
          <img src="/icon.svg" alt="" />
          <span>问渠</span>
        </div>
        <p className="eyebrow"><Wifi size={14} /> 局域网同步</p>
        <h1>这台设备还没有配对。</h1>
        <p className="pairing-lede">
          在电脑上打开问渠桌面版，进入「设置 → 手机访问」，用手机扫描二维码。手机和电脑需要在同一个 Wi-Fi 下。
        </p>
        <div className="pairing-steps">
          <div><span>01</span><p><Laptop size={15} /> 电脑打开问渠桌面版</p></div>
          <div><span>02</span><p><Wifi size={15} /> 确认手机连接同一 Wi-Fi</p></div>
          <div><span>03</span><p><KeyRound size={15} /> 扫码，或粘贴配对码</p></div>
        </div>
        <label className="pairing-input">
          <KeyRound size={15} />
          <input
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="粘贴电脑上显示的配对码"
            autoComplete="off"
            spellCheck={false}
            onKeyDown={(event) => { if (event.key === 'Enter') void pair(); }}
          />
        </label>
        {error && <p className="pairing-error">{error}</p>}
        <Button variant="primary" size="lg" full icon={<ArrowRight size={16} />} loading={loading} onClick={pair}>
          配对并打开
        </Button>
        <p className="pairing-foot"><ShieldCheck size={13} /> 配对码只用于同一 Wi-Fi 下的本机数据访问。不要在公开网络分享二维码。</p>
      </div>
    </div>
  );
}
