import dotenv from 'dotenv';
import fs from 'fs/promises';
import { replaceImagesForVariant } from './moyskladAPI.js';

dotenv.config();

async function main() {
  const action = process.argv[2];
  const planFile = process.argv[3];

  if (!action || !planFile || (action !== 'apply' && action !== 'revert')) {
    console.error('Usage: node src/replace_images_according_to_plan.js <apply|revert> <plan-file.json>');
    console.error('  apply  - Replace old images with new images');
    console.error('  revert - Restore old images from the plan backup');
    process.exit(1);
  }

  const isRevert = action === 'revert';
  const imagesKey = isRevert ? 'imagesOld' : 'imagesNew';
  const actionLabel = isRevert ? 'REVERTING' : 'APPLYING';

  console.log(`${actionLabel} replacement plan from ${planFile}...\n`);

  let plan;
  try {
    const planContent = await fs.readFile(planFile, 'utf-8');
    plan = JSON.parse(planContent);
  } catch (error) {
    console.error(`Failed to load plan file: ${error.message}`);
    process.exit(1);
  }

  if (!Array.isArray(plan)) {
    console.error('Plan file must contain a JSON array');
    process.exit(1);
  }

  console.log(`Plan contains ${plan.length} products to ${isRevert ? 'revert' : 'update'}\n`);

  let successCount = 0;
  let failCount = 0;
  let totalImagesReplaced = 0;

  for (let i = 0; i < plan.length; i++) {
    const entry = plan[i];
    const { productId } = entry;
    const images = entry[imagesKey];

    console.log(`[${i + 1}/${plan.length}] ${actionLabel} images for product ${productId}...`);

    if (!productId) {
      console.log(`  ⚠ Skipping plan entry ${i} - no productId`);
      failCount++;
      continue;
    }

    if (!images || !Array.isArray(images) || images.length === 0) {
      console.log(`  ⚠ Skipping product ${productId} - no ${imagesKey} in plan`);
      failCount++;
      continue;
    }

    // Prepare images for API (only filename and content)
    const imagesToUpload = [];
    let hasInvalidImage = false;

    for (let imgIdx = 0; imgIdx < images.length; imgIdx++) {
      const img = images[imgIdx];

      if (!img.filename) {
        console.log(`  ⚠ Product ${productId}, image index ${imgIdx}: missing filename`);
        hasInvalidImage = true;
      }
      if (!img.content) {
        console.log(`  ⚠ Product ${productId}, image index ${imgIdx}: missing content`);
        hasInvalidImage = true;
      }

      console.log(`    Image ${imgIdx}: ${img.filename || '(no filename)'}`);

      imagesToUpload.push({
        filename: img.filename,
        content: img.content
      });
    }

    if (hasInvalidImage) {
      console.log(`  ⚠ Skipping product ${productId} - has invalid images`);
      failCount++;
      continue;
    }

    try {
      await replaceImagesForVariant(productId, imagesToUpload);
      console.log(`  ✓ ${isRevert ? 'Reverted' : 'Replaced'} ${imagesToUpload.length} images for product ${productId}`);
      successCount++;
      totalImagesReplaced += imagesToUpload.length;
    } catch (error) {
      console.error(`  ✗ Failed for product ${productId}: ${error.message}`);
      failCount++;
    }
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`SUMMARY (${action.toUpperCase()})`);
  console.log('='.repeat(60));
  console.log(`Products ${isRevert ? 'reverted' : 'updated'} successfully: ${successCount}`);
  console.log(`Products failed: ${failCount}`);
  console.log(`Total images ${isRevert ? 'restored' : 'replaced'}: ${totalImagesReplaced}`);
  console.log('='.repeat(60));

  if (failCount > 0) {
    console.log('\n⚠ Some products failed to update. Check the logs above.');
    process.exit(1);
  } else {
    console.log('\n✓ All done!');
  }
}

main().catch(error => {
  console.error('Unexpected error:', error);
  process.exit(1);
});
