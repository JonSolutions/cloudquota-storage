import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function BucketCard({ bucket, uploadForm, onFormChange, onDeleteBucket, onUpload, onDeleteFile, onRenameBucket }) {
  const [renameValue, setRenameValue] = useState(bucket.name);

  async function handleUploadSubmit(e) {
    e.preventDefault();
    await onUpload(bucket.id);
  }

  async function handleRenameSubmit(e) {
    e.preventDefault();
    await onRenameBucket(bucket.id, renameValue);
  }

  return (
    <div className="bucket-card" data-testid={`bucket-${bucket.id}`}>
      <div className="header-row">
        <h2 style={{ margin: 0 }}>{bucket.name}</h2>
        <div>
          <span style={{ marginRight: '15px' }}>Used: {bucket.bucketSize.toFixed(2)} GB</span>
          <button
            className="btn-danger btn-small"
            onClick={() => onDeleteBucket(bucket.id)}
            data-testid={`del-bucket-${bucket.id}`}
          >
            Delete Bucket
          </button>
        </div>
      </div>

      <form onSubmit={handleRenameSubmit} style={{ marginBottom: '15px' }}>
        <input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          style={{ width: '200px' }}
          data-testid={`rename-input-${bucket.id}`}
        />
        <button type="submit" className="btn-small" data-testid={`rename-btn-${bucket.id}`}>
          Rename
        </button>
      </form>

      <form
        onSubmit={handleUploadSubmit}
        style={{ marginBottom: '20px', padding: '15px', background: '#f7fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}
      >
        <input
          value={uploadForm.name || ''}
          onChange={(e) => onFormChange(bucket.id, 'name', e.target.value)}
          placeholder="File Name"
          required
          style={{ width: '200px' }}
        />
        <input
          value={uploadForm.sizeGB || ''}
          onChange={(e) => onFormChange(bucket.id, 'sizeGB', e.target.value)}
          type="number"
          step="0.01"
          placeholder="Size (GB)"
          required
          style={{ width: '100px' }}
        />
        <button type="submit" data-testid={`upload-btn-${bucket.id}`}>
          Upload File
        </button>
      </form>

      <div>
        <h4 style={{ margin: '0 0 10px 0' }}>Stored Files:</h4>
        {bucket.files.length === 0 && <p style={{ color: '#a0aec0', margin: 0 }}>No files uploaded.</p>}
        {bucket.files.map((f) => (
          <div key={f.id} className="file-row" data-testid={`file-${f.id}`}>
            <span className="file-name" data-testid={`filename-${f.id}`}>
              {f.name}
            </span>
            <div className="file-actions">
              <span style={{ color: '#718096' }}>{f.sizeGB.toFixed(2)} GB</span>
              <button
                className="btn-small btn-danger btn-delete-file"
                onClick={() => onDeleteFile(bucket.id, f.id)}
                data-testid={`del-file-${f.id}`}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [data, setData] = useState({ userPlan: { limitGB: 50, globalUsedGB: 0, totalCost: 0 }, buckets: [] });
  const [newBucketName, setNewBucketName] = useState('');
  const [uploadForms, setUploadForms] = useState({});
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    setData(await api.getData());
  }, []);

  useEffect(() => {
    fetchData().catch((e) => setError(e.message));
  }, [fetchData]);

  async function handleCreateBucket(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createBucket(newBucketName);
      setNewBucketName('');
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteBucket(id) {
    setError('');
    try {
      await api.deleteBucket(id);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRenameBucket(id, name) {
    setError('');
    try {
      await api.renameBucket(id, name);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUpload(bucketId) {
    setError('');
    try {
      const form = uploadForms[bucketId] || {};
      await api.uploadFile(bucketId, form.name, form.sizeGB);
      setUploadForms((prev) => ({ ...prev, [bucketId]: { name: '', sizeGB: '' } }));
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteFile(bucketId, fileId) {
    setError('');
    try {
      await api.deleteFile(bucketId, fileId);
    } catch (err) {
      setError(err.message);
    }
  }

  function updateForm(id, field, value) {
    setUploadForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [field]: value } }));
  }

  const { userPlan, buckets } = data;
  const pctUsed = Math.min(100, (userPlan.globalUsedGB / userPlan.limitGB) * 100);

  return (
    <div className="container">
      <h1 style={{ margin: '0 0 5px 0' }}>CloudQuota Storage</h1>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <div className="card">
        <div className="header-row" style={{ border: 'none', padding: 0, margin: 0 }}>
          <h3 style={{ margin: 0 }}>Global Plan Usage</h3>
          <div style={{ textAlign: 'right' }}>
            <div data-testid="global-text" style={{ fontWeight: 'bold' }}>
              {userPlan.globalUsedGB.toFixed(2)} GB / {userPlan.limitGB} GB
            </div>
            <div data-testid="global-cost" style={{ fontSize: '14px', color: '#718096' }}>
              Est. Monthly Cost: ${userPlan.totalCost.toFixed(2)}
            </div>
          </div>
        </div>
        <div className="usage-bar-bg">
          <div className="usage-bar-fill" data-testid="usage-bar-fill" style={{ width: `${pctUsed}%` }} />
        </div>
      </div>

      <form className="card" onSubmit={handleCreateBucket} style={{ background: '#edf2f7' }}>
        <input
          value={newBucketName}
          onChange={(e) => setNewBucketName(e.target.value)}
          placeholder="New Bucket Name"
          required
          style={{ width: '250px' }}
        />
        <button type="submit" data-testid="create-bucket-btn">
          Create Bucket
        </button>
      </form>

      {buckets.map((bucket) => (
        <BucketCard
          key={bucket.id}
          bucket={bucket}
          uploadForm={uploadForms[bucket.id] || {}}
          onFormChange={updateForm}
          onDeleteBucket={handleDeleteBucket}
          onRenameBucket={handleRenameBucket}
          onUpload={handleUpload}
          onDeleteFile={handleDeleteFile}
        />
      ))}
    </div>
  );
}
