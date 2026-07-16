import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import Card from './components/Card';
import Toggle from './components/Toggle';
import EmailChip from './components/EmailChip';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inputStyle = {
  padding: '6px 10px',
  border: '1px solid #DFE1E6',
  borderRadius: 4,
  fontSize: 14,
  color: '#172B4D'
};

const fieldLabelStyle = { fontSize: 12, fontWeight: 600, color: '#42526E', marginBottom: 4, display: 'block' };

function App() {
  const [spaceId, setSpaceId] = useState(null);
  const [config, setConfig] = useState(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState(null);
  const [saveStatus, setSaveStatus] = useState(null); // null | 'saving' | 'saved' | 'error'
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaRootId, setNewAreaRootId] = useState('');
  const [areaError, setAreaError] = useState(null);

  useEffect(() => {
    view.getContext().then((ctx) => setSpaceId(ctx.extension?.space?.id));
  }, []);

  useEffect(() => {
    if (spaceId) {
      invoke('getAdminConfig', { spaceId })
        .then(setConfig)
        .catch((err) => {
          if (err.message?.includes('Unauthorized')) {
            setUnauthorized(true);
          } else {
            console.error('Lỗi khi fetch config:', err);
          }
        });
    }
  }, [spaceId]);

  if (unauthorized) {
    return (
      <div style={{
        padding: 32,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        color: '#DE350B',
        backgroundColor: '#FFEBE6',
        borderRadius: 4,
        margin: 24,
        border: '1px solid #FFBDAD',
        fontSize: 14,
        fontWeight: 500
      }}>
        ⚠️ Bạn không có quyền truy cập trang cài đặt. Chỉ Space Admin mới có quyền cấu hình SpaceHealth.
      </div>
    );
  }

  if (!config) {
    return (
      <div style={{ padding: 32, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', color: '#6B778C' }}>
        Loading...
      </div>
    );
  }

  const updateThreshold = (key, value) => {
    setConfig({ ...config, thresholds: { ...config.thresholds, [key]: value } });
  };

  const toggleEnabled = () => {
    setConfig({ ...config, digestConfig: { ...config.digestConfig, enabled: !config.digestConfig.enabled } });
  };

  const addRecipient = () => {
    const email = newEmail.trim();
    if (!EMAIL_REGEX.test(email)) {
      setEmailError('Email không hợp lệ');
      return;
    }
    if (config.digestConfig.recipients.includes(email)) {
      setEmailError('Email đã có trong danh sách');
      return;
    }
    setConfig({ ...config, digestConfig: { ...config.digestConfig, recipients: [...config.digestConfig.recipients, email] } });
    setNewEmail('');
    setEmailError(null);
  };

  const removeRecipient = (email) => {
    setConfig({
      ...config,
      digestConfig: { ...config.digestConfig, recipients: config.digestConfig.recipients.filter((r) => r !== email) }
    });
  };

  const addArea = () => {
    const name = newAreaName.trim();
    const rootId = newAreaRootId.trim();
    if (!name || !rootId) {
      setAreaError('Vui lòng nhập đầy đủ tên và root page ID');
      return;
    }
    if (config.areas?.some((a) => a.rootPageId === rootId)) {
      setAreaError('Root Page ID này đã được gán cho area khác');
      return;
    }
    const updatedAreas = [...(config.areas || []), { name, rootPageId: rootId }];
    setConfig({ ...config, areas: updatedAreas });
    setNewAreaName('');
    setNewAreaRootId('');
    setAreaError(null);
  };

  const removeArea = (index) => {
    const updatedAreas = (config.areas || []).filter((_, idx) => idx !== index);
    setConfig({ ...config, areas: updatedAreas });
  };

  const handleSave = async () => {
    setSaveStatus('saving');
    try {
      const saved = await invoke('updateConfig', {
        spaceId,
        thresholds: config.thresholds,
        digestConfig: config.digestConfig,
        areas: config.areas
      });
      setConfig(saved);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus(null), 2500);
    } catch (err) {
      setSaveStatus('error');
    }
  };

  return (
    <div
      style={{
        padding: '24px 32px 80px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        maxWidth: 560,
        color: '#172B4D'
      }}
    >
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>SpaceHealth Settings</h1>
        <p style={{ fontSize: 13, color: '#6B778C', margin: '4px 0 0' }}>
          Cấu hình email digest hàng tuần, ngưỡng phát hiện issue và phân chia Area cho space này.
        </p>
      </header>

      <Card title="Email Digest" description="Gửi báo cáo Space Health hàng tuần qua email vào 2AM thứ Hai.">
        <Toggle checked={config.digestConfig.enabled} onChange={toggleEnabled} label="Enable weekly digest" />

        <div style={{ marginTop: 16 }}>
          <span style={fieldLabelStyle}>Recipients</span>
          {config.digestConfig.recipients.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {config.digestConfig.recipients.map((email) => (
                <EmailChip key={email} email={email} onRemove={() => removeRecipient(email)} />
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="email"
              placeholder="email@example.com"
              value={newEmail}
              onChange={(e) => {
                setNewEmail(e.target.value);
                setEmailError(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && addRecipient()}
              style={{ ...inputStyle, flex: 1 }}
            />
            <button
              onClick={addRecipient}
              style={{
                padding: '6px 14px',
                border: '1px solid #DFE1E6',
                borderRadius: 4,
                background: '#F4F5F7',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                color: '#172B4D'
              }}
            >
              + Add
            </button>
          </div>
          {emailError && <div style={{ color: '#DE350B', fontSize: 12, marginTop: 6 }}>{emailError}</div>}
        </div>
      </Card>

      <Card title="Thresholds" description="Ngưỡng dùng để phát hiện các issue khi scan space.">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <span style={fieldLabelStyle}>Stale after (days)</span>
            <input
              type="number"
              min={1}
              value={config.thresholds.staleDays}
              onChange={(e) => updateThreshold('staleDays', Number(e.target.value))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
          <div>
            <span style={fieldLabelStyle}>Min word count</span>
            <input
              type="number"
              min={0}
              value={config.thresholds.minWordCount}
              onChange={(e) => updateThreshold('minWordCount', Number(e.target.value))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
          <div>
            <span style={fieldLabelStyle}>Duplicate similarity (0-1)</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={config.thresholds.duplicateSimilarity}
              onChange={(e) => updateThreshold('duplicateSimilarity', Number(e.target.value))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
          <div>
            <span style={fieldLabelStyle}>Grace period (days)</span>
            <input
              type="number"
              min={0}
              value={config.thresholds.gracePeriodDays ?? 14}
              onChange={(e) => updateThreshold('gracePeriodDays', Number(e.target.value))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
        </div>
      </Card>

      <Card title="Areas Boundaries" description="Phân chia các Area trong Space dựa trên cây phân cấp trang.">
        {config.areas && config.areas.length > 0 ? (
          <div style={{ marginBottom: 16 }}>
            {config.areas.map((area, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  border: '1px solid #DFE1E6',
                  borderRadius: 4,
                  marginBottom: 8,
                  background: '#FAFBFC'
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{area.name}</div>
                  <div style={{ fontSize: 12, color: '#6B778C' }}>Root Page ID: {area.rootPageId}</div>
                </div>
                <button
                  onClick={() => removeArea(idx)}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: '#DE350B',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: '#6B778C', marginBottom: 16 }}>
            Chưa có Area nào được cấu hình.
          </div>
        )}

        <div style={{ border: '1px dashed #DFE1E6', borderRadius: 4, padding: 12, background: '#FAFBFC' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Add New Area</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <span style={fieldLabelStyle}>Area Name</span>
              <input
                type="text"
                placeholder="e.g. Engineering"
                value={newAreaName}
                onChange={(e) => setNewAreaName(e.target.value)}
                style={{ ...inputStyle, width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div>
              <span style={fieldLabelStyle}>Root Page ID</span>
              <input
                type="text"
                placeholder="e.g. 12345678"
                value={newAreaRootId}
                onChange={(e) => setNewAreaRootId(e.target.value)}
                style={{ ...inputStyle, width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <button
              onClick={addArea}
              style={{
                alignSelf: 'flex-start',
                padding: '6px 14px',
                border: '1px solid #DFE1E6',
                borderRadius: 4,
                background: '#FAFBFC',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                marginTop: 4,
                color: '#172B4D'
              }}
            >
              Add Area
            </button>
            {areaError && <div style={{ color: '#DE350B', fontSize: 12, marginTop: 4 }}>{areaError}</div>}
          </div>
        </div>
      </Card>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
        <button
          onClick={handleSave}
          disabled={saveStatus === 'saving'}
          style={{
            padding: '8px 20px',
            border: 'none',
            borderRadius: 4,
            background: saveStatus === 'saving' ? '#4C9AFF' : '#0052CC',
            color: '#fff',
            fontSize: 14,
            fontWeight: 600,
            cursor: saveStatus === 'saving' ? 'default' : 'pointer'
          }}
        >
          {saveStatus === 'saving' ? 'Saving...' : 'Save settings'}
        </button>
        {saveStatus === 'saved' && (
          <span style={{ color: '#00875A', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
            ✓ Saved
          </span>
        )}
        {saveStatus === 'error' && <span style={{ color: '#DE350B', fontSize: 13 }}>Save failed - thử lại</span>}
      </div>
    </div>
  );
}

export default App;
