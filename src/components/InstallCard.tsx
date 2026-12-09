import { useEffect, useState } from 'react';
import { Check, Download, Share, Smartphone, WifiOff } from 'lucide-react';
import { Button } from './Button';
import {
  canInstall,
  isAndroid,
  isIos,
  isStandalone,
  promptInstall,
  subscribeInstall,
} from '../lib/pwa';
import { toast } from '../lib/toast';

export function InstallCard() {
  const [installable, setInstallable] = useState(canInstall());
  const [installed, setInstalled] = useState(isStandalone());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeInstall(() => {
      setInstallable(canInstall());
      setInstalled(isStandalone());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  async function install() {
    setBusy(true);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setInstalled(true);
        toast('已开始安装问渠。', 'success');
      } else if (outcome === 'unavailable') {
        toast(isIos() ? 'iPhone 请用 Safari 的「分享 → 添加到主屏幕」。' : '请从浏览器菜单选择「安装应用 / 添加到主屏幕」。', 'info');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel settings-panel install-panel">
      <div className="settings-head">
        <div>
          <p className="eyebrow"><Smartphone size={14} /> 手机独立版</p>
          <h2>{installed ? '已经装到这台设备。' : '把问渠装到手机桌面。'}</h2>
        </div>
        <span className={installed ? 'status-pill on' : 'status-pill'}>
          {installed ? '已安装' : installable ? '可安装' : '网页版'}
        </span>
      </div>

      <p className="settings-lede">
        这是一个可以离线使用的网页应用。安装后不需要电脑开着，也不需要应用商店；资料和复习记录保存在这台设备上。
      </p>

      <div className="install-benefits">
        <span><WifiOff size={15} /> 没网也能打开</span>
        <span><Check size={15} /> 电脑关机不影响</span>
        <span><Smartphone size={15} /> 像 App 一样全屏</span>
      </div>

      {installed ? (
        <div className="install-state">
          <Check size={18} />
          <span>已从主屏幕启动。数据在这台设备本地；建议定期在「数据」里导出完整备份。</span>
        </div>
      ) : (
        <>
          <div className="install-steps">
            {isIos() ? (
              <>
                <p><strong>iPhone / iPad</strong>：用 Safari 打开本页，点底部的「分享」<Share size={14} />，选择「添加到主屏幕」。</p>
                <p className="settings-muted">必须用 Safari；微信内置浏览器不能安装。</p>
              </>
            ) : isAndroid() ? (
              <>
                <p><strong>Android</strong>：用 Chrome 打开本页，点右上角菜单，选择「安装应用」或「添加到主屏幕」。</p>
                <p className="settings-muted">如果菜单里没有安装项，先刷新一次页面，等缓存完成。</p>
              </>
            ) : (
              <>
                <p><strong>电脑/平板</strong>：在 Edge 或 Chrome 地址栏右侧点安装图标，或从浏览器菜单选择「安装问渠」。</p>
                <p className="settings-muted">安装后可以断网打开；数据保存在当前浏览器。</p>
              </>
            )}
          </div>
          <div className="install-actions">
            <Button
              variant="primary"
              size="sm"
              icon={busy ? <Download size={14} className="spin" /> : <Download size={14} />}
              onClick={install}
              disabled={busy}
            >
              {installable ? '安装到这台设备' : '查看安装方法'}
            </Button>
            <span className="settings-muted">已安装的设备不会重复安装。</span>
          </div>
        </>
      )}
    </section>
  );
}
