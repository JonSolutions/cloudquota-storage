const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// In-memory data store. Kept intentionally simple since the app only
// needs to survive a single server process lifetime for this exercise.
const userPlan = { limitGB: 50, costPerGB: 1.0 };
let buckets = [];
let nextBucketId = 1;
let nextFileId = 1;

function findBucket(id) {
  return buckets.find((b) => b.id === id) || null;
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/data', (req, res) => {
  let globalUsedGB = 0;
  const enrichedBuckets = buckets.map((bucket) => {
    let bucketSize = 0;
    bucket.files.forEach((f) => {
      bucketSize += f.sizeGB;
      globalUsedGB += f.sizeGB;
    });
    return { ...bucket, bucketSize, files: bucket.files.filter((f) => !f.deleted) };
  });

  const totalCost = Math.floor(globalUsedGB * userPlan.costPerGB * 100) / 100;

  res.json({
    userPlan: { ...userPlan, globalUsedGB, totalCost },
    buckets: enrichedBuckets
  });
});

app.post('/api/buckets', (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'a bucket name is required' });
  }
  const newBucket = { id: nextBucketId++, name, files: [] };
  buckets.push(newBucket);
  res.status(201).json(newBucket);
});

app.put('/api/buckets/:id/rename', (req, res) => {
  const id = Number(req.params.id);
  const bucket = findBucket(id);
  if (!bucket) {
    return res.status(404).json({ error: `no bucket with id ${id}` });
  }
  const newName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!newName) {
    return res.status(400).json({ error: 'a bucket name is required' });
  }
  bucket.name = newName;
  res.status(200).json(bucket);
});

app.delete('/api/buckets/:id', (req, res) => {
  const id = req.params.id;
  const index = buckets.findIndex((b) => b.id === id);
  if (index === -1) {
    return res.status(404).json({ error: `no bucket with id ${id}` });
  }
  buckets.splice(index, 1);
  res.status(200).json({ deleted: true, id });
});

app.post('/api/buckets/:id/files', (req, res) => {
  const id = Number(req.params.id);
  const bucket = findBucket(id);
  if (!bucket) {
    return res.status(404).json({ error: `no bucket with id ${id}` });
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const sizeGB = Number(req.body.sizeGB);
  if (!name || !Number.isFinite(sizeGB) || sizeGB <= 0) {
    return res.status(400).json({ error: 'a file name and a positive size are required' });
  }

  let currentGlobalUsed = 0;
  buckets.forEach((b) => {
    b.files.forEach((f) => {
      if (!f.deleted) currentGlobalUsed += f.sizeGB;
    });
  });

  if (currentGlobalUsed + sizeGB >= userPlan.limitGB) {
    return res.status(400).json({ error: 'storage plan limit exceeded' });
  }

  const newFile = { id: nextFileId++, name, sizeGB, deleted: false };
  bucket.files.push(newFile);
  res.status(201).json(bucket);
});

app.delete('/api/buckets/:bId/files/:fId', (req, res) => {
  const bId = Number(req.params.bId);
  const fId = Number(req.params.fId);
  const bucket = findBucket(bId);
  if (!bucket) {
    return res.status(404).json({ error: `no bucket with id ${bId}` });
  }
  const file = bucket.files.find((f) => f.id === fId);
  if (!file) {
    return res.status(404).json({ error: `no file with id ${fId}` });
  }
  file.deleted = true;
  res.status(200).json({ deleted: true, id: fId });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`CloudQuota backend listening on port ${PORT}`);
});

module.exports = app;
