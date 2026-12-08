import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Upload } from 'lucide-react';
import { csvExample, parseActivityFile } from '../importActivities';
import type { ImportedActivities } from '../importActivities';

function downloadExample() {
  const url = URL.createObjectURL(new Blob([csvExample], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '个人活动模板.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ActivityImport({ onImport }: { onImport: (data: ImportedActivities) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const file = values.get('file');
    if (!(file instanceof File) || !file.name || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const incoming = parseActivityFile(await file.text(), file.name.replace(/\.csv$/i, ''), Number(values.get('age')), values.get('sex') === 'female' ? 'female' : 'male');
      if (!dialog.current?.open) return;
      onImport(incoming);
      dialog.current.close();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取文件失败，请重试。');
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" className="personal-import-trigger" aria-haspopup="dialog" onClick={() => { setMessage(''); form.current?.reset(); dialog.current?.showModal(); }}><Upload size={14} aria-hidden="true" /><span>导入 CSV</span></button>
    <dialog className="activity-import" ref={dialog} aria-labelledby="activity-import-title" onCancel={event => { if (busy) event.preventDefault(); }}>
      <form ref={form} onSubmit={submit}>
        <h3 id="activity-import-title">导入个人活动</h3>
        <p>每个文件对应一人。文件仅在本页读取，刷新后清除。</p>
        <button type="button" className="personal-text-button" onClick={downloadExample}>下载 CSV 模板</button>
        <p>按模板填写连续日期，一次活动一行。无活动日填写日期、名称“无活动”和时长 0，其余留空。保存为 UTF-8 CSV。</p>
        <label>活动文件<input type="file" name="file" accept=".csv,text/csv" required /></label>
        <div className="activity-import-person">
          <label>年龄<input type="number" name="age" min="1" max="120" required /></label>
          <label>参考人群性别<select name="sex" required defaultValue=""><option value="" disabled>请选择</option><option value="female">女</option><option value="male">男</option></select></label>
        </div>
        {message && <p role="alert">{message}</p>}
        <div className="activity-import-actions"><button type="button" disabled={busy} onClick={() => dialog.current?.close()}>取消</button><button disabled={busy}>{busy ? '正在读取…' : '导入并查看'}</button></div>
      </form>
    </dialog>
  </>;
}
