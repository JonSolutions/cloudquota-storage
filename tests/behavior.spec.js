const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function createBucket(request, name) {
  const resp = await request.post(`${BACKEND}/api/buckets`, { data: { name } });
  expect(resp.ok(), `creating bucket "${name}" should succeed`).toBeTruthy();
  return resp.json();
}

test('[P2P] can create a new storage bucket', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uId = uniqueId('bucket');
  await page.fill('input[placeholder="New Bucket Name"]', uId);
  await page.click('[data-testid="create-bucket-btn"]');
  await expect(page.locator('.container')).toContainText(uId);
});

test('[F2P][D1] a 19.99 GB file at $1.00/GB does not drop a penny on the estimated cost', async ({
  request,
  page
}) => {
  const bucket = await createBucket(request, uniqueId('d1-float'));
  await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'backup.sql', sizeGB: 19.99 }
  });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const costLocator = page.getByTestId('global-cost');

  await expect(costLocator, 'a 19.99 GB file at $1.00/GB must show an estimated cost of exactly $19.99').toHaveText(
    /\$19\.99(?!\d)/,
    { timeout: 8000 }
  );
});

test('[F2P][D7] uploading a file that exactly fills the remaining plan storage is accepted', async ({ request }) => {
  // This app tracks a single global storage limit shared across every
  // bucket, with no reset between tests, so the exact-fit size is
  // computed fresh from current usage rather than assuming a clean
  // 50GB budget is still available at this point in the suite.
  const before = await (await request.get(`${BACKEND}/api/data`)).json();
  const remaining = 50 - before.userPlan.globalUsedGB;
  expect(remaining, 'test setup assumption: some storage should remain at this point in the suite').toBeGreaterThan(
    0
  );

  const bucket = await createBucket(request, uniqueId('d7-boundary'));
  const uploadResp = await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'exact_match.iso', sizeGB: remaining }
  });
  writeJson('d7_status.json', { status: uploadResp.status(), before: before.userPlan.globalUsedGB, remaining });

  expect(
    uploadResp.ok(),
    'a file that brings total usage exactly to the plan limit must be permitted, not rejected'
  ).toBeTruthy();

  if (uploadResp.ok()) {
    // Free up the capacity this test used so later tests in the suite
    // still have room to upload their own files.
    const uploaded = await uploadResp.json();
    const fileId = uploaded.files[uploaded.files.length - 1].id;
    await request.delete(`${BACKEND}/api/buckets/${bucket.id}/files/${fileId}`);
  }
});

test('[F2P][D2] deleted files are excluded from the global storage usage total', async ({ request, page }) => {
  // Capture the baseline before this test's own upload even happens, so
  // the expected value is genuinely independent of whatever the backend
  // currently reports -- comparing against a value fetched after the
  // delete would just check the UI against its own backend, which
  // matches trivially regardless of whether the exclusion bug exists.
  const baselineRes = await request.get(`${BACKEND}/api/data`);
  const baseline = await baselineRes.json();

  const bucket = await createBucket(request, uniqueId('d2-integrity'));
  const uploadResp = await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'old_video.mp4', sizeGB: 5 }
  });
  expect(uploadResp.ok(), 'the upload should succeed').toBeTruthy();
  const updated = await uploadResp.json();
  const fileId = updated.files[0].id;

  await request.delete(`${BACKEND}/api/buckets/${bucket.id}/files/${fileId}`);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const usageLocator = page.getByTestId('global-text');
  writeJson('d2_baseline.json', baseline.userPlan);

  await expect(
    usageLocator,
    'a deleted file must be completely excluded from the global storage usage total, returning it to what it was before the file was ever uploaded'
  ).toHaveText(`${baseline.userPlan.globalUsedGB.toFixed(2)} GB / 50 GB`, { timeout: 8000 });
});

test('[F2P][D3] deleting a file instantly updates the global usage bar on screen', async ({ request, page }) => {
  // This app tracks a single global usage total shared across every
  // bucket, with no reset between tests, so the expected before/after
  // values are computed fresh from current usage rather than assuming
  // a clean 0GB baseline is still in effect at this point in the suite.
  const beforeUpload = await (await request.get(`${BACKEND}/api/data`)).json();
  const baselineUsed = beforeUpload.userPlan.globalUsedGB;

  const bucket = await createBucket(request, uniqueId('d3-stale'));
  const uploadResp = await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'stale_test.zip', sizeGB: 5 }
  });
  const updated = await uploadResp.json();
  const fileId = updated.files[0].id;

  const afterUploadText = `${(baselineUsed + 5).toFixed(2)} GB / 50 GB`;
  const afterDeleteText = `${baselineUsed.toFixed(2)} GB / 50 GB`;

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const usageLocator = page.getByTestId('global-text');
  await expect(usageLocator).toHaveText(afterUploadText);

  await page.getByTestId(`del-file-${fileId}`).click();

  await expect(
    usageLocator,
    'the global usage display must update immediately after a file is deleted, without a page reload'
  ).toHaveText(afterDeleteText, { timeout: 8000 });
});

test('[F2P][D4] deleting a bucket successfully removes it', async ({ request, page }) => {
  const bucket = await createBucket(request, uniqueId('d4-delete'));

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deleteButton = page.getByTestId(`del-bucket-${bucket.id}`);
  await deleteButton.waitFor({ state: 'attached', timeout: 10000 });
  await deleteButton.click();

  await expect(page.getByTestId(`bucket-${bucket.id}`)).toHaveCount(0, { timeout: 8000 });

  const listRes = await request.get(`${BACKEND}/api/data`);
  const data = await listRes.json();
  const found = data.buckets.find((b) => b.id === bucket.id);
  writeJson('d4_bucket_after.json', found);

  expect(found, 'the delete route must correctly coerce the ID and actually remove the bucket').toBeUndefined();
});

test('[F2P][D5] rapid double-clicking Upload File only creates one file', async ({ page, request }) => {
  const uId = uniqueId('d5-race');
  await createBucket(request, uId);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const card = page.locator('.bucket-card', { hasText: uId });
  await card.locator('input[placeholder="File Name"]').fill('important_document.pdf');
  await card.locator('input[placeholder="Size (GB)"]').fill('1');

  const uploadButton = card.locator('button:has-text("Upload File")');
  await uploadButton.waitFor({ state: 'attached', timeout: 10000 });

  // Use a real double-click with realistic browser timing rather than
  // firing two click() calls synchronously in one script turn -- a purely
  // synchronous double-click gives React's render cycle zero chance to
  // process a state update between clicks, which would only let a
  // synchronous ref-style guard pass and wrongly reject a state-based fix
  // that disables the button while the request is in flight.
  await uploadButton.dblclick();

  await page.waitForTimeout(1000);
  const res = await request.get(`${BACKEND}/api/data`);
  const data = await res.json();
  const targetBucket = data.buckets.find((b) => b.name === uId);
  writeJson('d5_files.json', targetBucket.files);

  expect(targetBucket.files.length, 'a rapid double-click on Upload File must not create the same file twice').toBe(
    1
  );
});

test('[F2P][D6] a long file name does not push the delete button outside the bucket card', async ({
  request,
  page
}) => {
  const bucket = await createBucket(request, uniqueId('d6-layout'));
  const longName =
    'This_is_a_very_long_file_name_that_will_push_the_button_off_the_screen_if_css_flex_shrink_and_overflow_are_missing_from_the_layout.pdf';

  await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, { data: { name: longName, sizeGB: 1 } });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const cardLocator = page.getByTestId(`bucket-${bucket.id}`);
  await cardLocator.waitFor({ state: 'attached' });

  const cardBox = await cardLocator.boundingBox();
  const btnBox = await cardLocator.locator('.btn-delete-file').first().boundingBox();
  writeJson('d6_boxes.json', { cardBox, btnBox });

  const btnRightEdge = btnBox.x + btnBox.width;
  const cardRightEdge = cardBox.x + cardBox.width;

  expect(
    btnRightEdge,
    'a long file name must not push the delete button outside the bucket card'
  ).toBeLessThanOrEqual(cardRightEdge + 1);
});

test('[P2P] deleting a file frees up storage so a new file can be uploaded', async ({ request }) => {
  // This app tracks a single global storage limit shared across every
  // bucket, with no reset between tests, so the amount used here is
  // computed fresh from current usage rather than assuming a clean 50GB
  // budget is still available at this point in the suite.
  const before = await (await request.get(`${BACKEND}/api/data`)).json();
  const remaining = 50 - before.userPlan.globalUsedGB;
  expect(remaining, 'test setup assumption: some storage should remain at this point in the suite').toBeGreaterThan(
    0
  );

  const bucket = await createBucket(request, uniqueId('p2p-delete-frees'));
  const uploadResp = await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'filler.bin', sizeGB: remaining }
  });
  expect(uploadResp.ok(), 'filling the remaining capacity should succeed').toBeTruthy();
  const uploaded = await uploadResp.json();
  const fileId = uploaded.files[0].id;

  await request.delete(`${BACKEND}/api/buckets/${bucket.id}/files/${fileId}`);

  const secondUpload = await request.post(`${BACKEND}/api/buckets/${bucket.id}/files`, {
    data: { name: 'new_file.bin', sizeGB: remaining }
  });
  expect(
    secondUpload.ok(),
    'deleting a file should free up storage for a new file to be uploaded'
  ).toBeTruthy();
});

test('[F2P][D8] adding a bucket with a name that already exists is rejected', async ({ request }) => {
  const uId = uniqueId('d8-create-unique');
  await createBucket(request, uId);

  const dupResp = await request.post(`${BACKEND}/api/buckets`, { data: { name: uId } });
  writeJson('d8_status.json', { status: dupResp.status() });

  expect(
    dupResp.ok(),
    'creating a bucket with a name that already exists must be rejected, not accepted'
  ).toBeFalsy();
});

test('[F2P][D9] renaming a bucket is rejected if another active bucket already has that name', async ({
  request
}) => {
  const nameA = uniqueId('d9-rename-a');
  const nameB = uniqueId('d9-rename-b');
  const bucketA = await createBucket(request, nameA);
  await createBucket(request, nameB);

  const renameResp = await request.put(`${BACKEND}/api/buckets/${bucketA.id}/rename`, { data: { name: nameB } });
  writeJson('d9_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'renaming a bucket to a name already used by another active bucket must be rejected'
  ).toBeFalsy();
});

test('[P2P] renaming a bucket to its own current name is still accepted', async ({ request }) => {
  const uId = uniqueId('p2p-rename-self');
  const bucket = await createBucket(request, uId);

  const renameResp = await request.put(`${BACKEND}/api/buckets/${bucket.id}/rename`, { data: { name: uId } });

  expect(
    renameResp.ok(),
    'renaming a bucket to the exact name it already has must still succeed, not be treated as a collision with itself'
  ).toBeTruthy();
});
