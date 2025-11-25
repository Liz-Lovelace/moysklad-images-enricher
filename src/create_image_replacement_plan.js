import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { getImagesForVariant, downloadImage } from './moyskladAPI.js';

dotenv.config();

const EDITED_IMAGES_DIR = 'edited-images';

async function parseEditedImages() {
  const files = await fs.readdir(EDITED_IMAGES_DIR);
  const parsed = [];

  for (const file of files) {
    const ext = path.extname(file);
    if (ext.toLowerCase() !== '.jpg' && ext.toLowerCase() !== '.jpeg' && ext.toLowerCase() !== '.png') {
      console.log(`⚠ Skipping non-image file: ${file}`);
      continue;
    }

    const basename = path.basename(file, ext);
    const lastUnderscore = basename.lastIndexOf('_');

    if (lastUnderscore === -1) {
      console.log(`⚠ Invalid filename format (no underscore): ${file}`);
      continue;
    }

    const productId = basename.substring(0, lastUnderscore);
    const indexStr = basename.substring(lastUnderscore + 1);
    const index = parseInt(indexStr, 10);

    if (isNaN(index)) {
      console.log(`⚠ Invalid filename format (index not a number): ${file}`);
      continue;
    }

    // Read file content as base64
    const filePath = path.join(EDITED_IMAGES_DIR, file);
    const content = await fs.readFile(filePath);
    const base64Content = content.toString('base64');

    parsed.push({
      productId,
      index,
      originalFilename: file,
      content: base64Content
    });
  }

  return parsed;
}

function groupByProductId(parsedImages) {
  const grouped = new Map();

  for (const img of parsedImages) {
    if (!grouped.has(img.productId)) {
      grouped.set(img.productId, []);
    }
    grouped.get(img.productId).push(img);
  }

  // Sort each group by index
  for (const [productId, images] of grouped) {
    images.sort((a, b) => a.index - b.index);
  }

  return grouped;
}

async function main() {
  console.log('Creating image replacement plan...\n');
  console.log(`Reading edited images from ${EDITED_IMAGES_DIR}/\n`);

  // Step 1: Parse edited images
  const parsedImages = await parseEditedImages();
  console.log(`\nFound ${parsedImages.length} valid edited images\n`);

  if (parsedImages.length === 0) {
    console.log('No images to process. Exiting.');
    return;
  }

  // Step 2: Group by product ID
  const groupedImages = groupByProductId(parsedImages);
  console.log(`Found ${groupedImages.size} unique product IDs\n`);

  // Step 3: Build the replacement plan
  const plan = [];
  const warnings = [];
  let totalImagesReplaced = 0;

  for (const [productId, newImages] of groupedImages) {
    console.log(`Processing product ${productId}...`);

    // Fetch all images for this product from the API
    let apiImages;
    try {
      apiImages = await getImagesForVariant(productId);
    } catch (error) {
      warnings.push(`Could not fetch images for product ${productId}: ${error.message}`);
      console.log(`  ⚠ Failed to fetch from API`);
      continue;
    }

    if (apiImages.length === 0) {
      warnings.push(`Product ${productId} has no images in Moysklad`);
      console.log(`  ⚠ No images found in Moysklad`);
      continue;
    }

    // Check count match
    if (apiImages.length !== newImages.length) {
      warnings.push(`Product ${productId}: image count mismatch - Moysklad has ${apiImages.length}, edited-images has ${newImages.length}`);
      console.log(`  ⚠ Image count mismatch: API=${apiImages.length}, local=${newImages.length}`);
    }

    // Download old images and build imagesOld array
    const imagesOld = [];
    for (const apiImage of apiImages) {
      const imageId = apiImage.meta.href.split('/').pop();
      // Use the filename from API response
      let filename = apiImage.filename;
      if (!filename) {
        warnings.push(`Old image ${imageId} has no filename, using default filename ${imageId}.jpg`);
        filename = `${imageId}.jpg`;
      }
      console.log(`  Downloading old image ${imageId} (index ${apiImage.index})...`);

      try {
        const oldContent = await downloadImage(apiImage.meta.downloadHref);
        const oldBase64 = oldContent.toString('base64');

        imagesOld.push({
          filename,
          content: oldBase64,
          apiObject: apiImage
        });
      } catch (error) {
        warnings.push(`Failed to download image ${imageId} for product ${productId}: ${error.message}`);
        console.log(`    ⚠ Download failed`);
      }
    }

    // Build imagesNew array, mimicking old filenames
    const imagesNew = [];
    for (let i = 0; i < newImages.length; i++) {
      const newImg = newImages[i];

      // Use the old filename if we have one at this index, otherwise generate one
      let filename;
      if (i < imagesOld.length) {
        filename = imagesOld[i].filename;
      } else {
        filename = `new_${newImg.index}.jpg`;
        console.log(`  ⚠ New image at index ${newImg.index} has no corresponding old image, generating new filename ${filename}`);
        warnings.push(`Product ${productId}: new image at index ${newImg.index} has no corresponding old image`);
      }

      imagesNew.push({
        filename,
        content: newImg.content
      });
    }

    // Validate no empty fields
    for (const img of imagesOld) {
      if (!img.filename) warnings.push(`Product ${productId}: old image has empty filename`);
      if (!img.content) warnings.push(`Product ${productId}: old image has empty content`);
    }
    for (const img of imagesNew) {
      if (!img.filename) warnings.push(`Product ${productId}: new image has empty filename`);
      if (!img.content) warnings.push(`Product ${productId}: new image has empty content`);
    }

    plan.push({
      productId,
      imagesOld,
      imagesNew
    });

    totalImagesReplaced += Math.min(imagesOld.length, imagesNew.length);
    console.log(`  ✓ Added to plan: ${imagesOld.length} old, ${imagesNew.length} new`);
  }

  // Step 4: Output warnings
  if (warnings.length > 0) {
    console.log(`\n${'='.repeat(60)}`);
    console.log('WARNINGS:');
    console.log('='.repeat(60));
    for (const warning of warnings) {
      console.log(`⚠ ${warning}`);
    }
  }

  // Step 5: Save the plan
  const timestamp = Date.now();
  const planFilename = `replacement-plan-${timestamp}.json`;

  await fs.writeFile(planFilename, JSON.stringify(plan, null, 2), 'utf-8');

  // Step 6: Summary
  console.log(`\n${'='.repeat(60)}`);
  console.log('SUMMARY');
  console.log('='.repeat(60));
  console.log(`Products affected: ${plan.length}`);
  console.log(`Total images to replace: ${totalImagesReplaced}`);
  console.log(`Warnings: ${warnings.length}`);
  console.log(`\n✓ Plan saved to ${planFilename}`);
}

main().catch(console.error);

