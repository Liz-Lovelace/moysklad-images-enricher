import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import mime from 'mime-types';
import { google } from 'googleapis';
import fs from 'fs/promises';

dotenv.config();

// Initialize S3 client
const s3Client = new S3Client({
  endpoint: `https://${process.env.S3_DOMAIN}`,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
  region: 'eu-central-003',
});

async function uploadBuffer(filename, buffer) {
  const command = new PutObjectCommand({
    Bucket: process.env.S3_BUCKET_NAME,
    Key: filename,
    Body: buffer,
    ACL: 'public-read',
    ContentType: mime.lookup(filename) || 'image/jpeg',
  });

  await s3Client.send(command);

  return `https://${process.env.S3_BUCKET_NAME}.${process.env.S3_DOMAIN}/${filename}`;
}

async function moyskladAPI(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${process.env.API_TOKEN}`,
      'Accept': 'application/json;charset=utf-8',
      'Accept-Encoding': 'gzip'
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }

  return await response.json();
}

async function getDownloadableImageLink(href) {
  const response = await fetch(href, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${process.env.API_TOKEN}`,
      'Accept-Encoding': 'gzip'
    },
    redirect: 'manual'
  });

  return response.headers.get('location');
}

async function getAllImagesForVariant(variantId) {
  console.log(`  Fetching images for variant ${variantId}...`);

  // Fetch images for this variant
  const imagesUrl = `https://api.moysklad.ru/api/remap/1.2/entity/variant/${variantId}/images`;
  const imagesData = await moyskladAPI(imagesUrl);

  if (!imagesData.rows || imagesData.rows.length === 0) {
    console.log(`  No images found for variant ${variantId}`);
    return [];
  }

  console.log(`  Found ${imagesData.rows.length} images`);

  const processedImages = [];

  for (let i = 0; i < imagesData.rows.length; i++) {
    const image = imagesData.rows[i];

    // Extract image ID from meta.href
    const imageId = image.meta.href.split('/').pop();

    console.log(`  [${i + 1}/${imagesData.rows.length}] Processing image ${imageId}...`);

    // Get download link
    const downloadLink = await getDownloadableImageLink(image.meta.downloadHref);

    // Download the image
    const imageBuffer = await fetch(downloadLink).then(res => res.arrayBuffer());

    // Upload to S3
    const filename = `${imageId}.jpg`;

    try {
      const s3Url = await uploadBuffer(filename, Buffer.from(imageBuffer));
      console.log(`    ✓ Uploaded: ${s3Url}`);

      processedImages.push({
        s3Url,
        imageId,
        index: i
      });
    } catch (error) {
      console.error(`    ✗ S3 Upload failed:`, error);
      throw error;
    }
  }

  return processedImages;
}

function extractProductName(product) {
  // Only use parent product name
  return product.parentProduct?.name || 'NOT FOUND';
}

function extractDimensions(product) {
  // Only use parent product attributes with name "Размер"
  const sizeAttr = product.parentProduct?.attributes?.find(a => a.name === 'Размер');
  return sizeAttr ? sizeAttr.value : 'NOT FOUND';
}

function extractColor(product) {
  // Get all characteristics starting with "цвет"
  const colorChars = product.characteristics?.filter(c => c.name.startsWith('цвет')) || [];

  if (colorChars.length === 0) {
    return 'NOT FOUND';
  }

  // Join all color values with commas
  return colorChars.map(c => c.value).join(', ');
}

async function updateGoogleSheet(rows) {
  console.log('\nUpdating Google Sheet...');

  const credentials = JSON.parse(process.env.GOOGLE_AUTH_JSON);

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const client = await auth.getClient();
  const sheets = google.sheets({ version: 'v4', auth: client });

  // Prepare values with header row
  const values = [
    ['Изображение', 'ID изображения', 'Индекс изображения', 'Название', 'Размеры', 'Цвет', 'Moysklad'],
    ...rows
  ];

  try {
    // Clear the existing data in the sheet
    await sheets.spreadsheets.values.clear({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: 'A1:Z',
    });

    // Write the new data to the sheet
    await sheets.spreadsheets.values.update({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: 'A1',
      valueInputOption: 'USER_ENTERED',
      resource: {
        values,
      },
    });

    console.log('✓ Data written to Google Sheet successfully.');
  } catch (error) {
    console.error('Error writing data to Google Sheet:', error);
    throw error;
  }
}

async function main() {
  console.log('Loading products from products.json...\n');

  // Load the full products data
  const allProducts = JSON.parse(await fs.readFile('products.json', 'utf-8'));

  // Filter for article g1014 only
  const targetProducts = allProducts.filter(p => p.parentProduct?.article === 'g1014');

  console.log(`Found ${targetProducts.length} products with article g1014\n`);

  const rows = [];

  for (let i = 0; i < targetProducts.length; i++) {
    const product = targetProducts[i];

    const name = extractProductName(product);
    const dimensions = extractDimensions(product);
    const color = extractColor(product);
    const link = product.meta?.uuidHref || null;

    console.log(`\n[${i + 1}/${targetProducts.length}] Processing: ${name} - ${color}`);
    console.log(`  Dimensions: ${dimensions}`);
    console.log(`  Link: ${link}`);

    try {
      // Get all images and upload to S3
      const images = await getAllImagesForVariant(product.id);

      if (images.length === 0) {
        console.log(`  ⚠ Skipping - no images found`);
        continue;
      }

      // Add one row per image
      for (const image of images) {
        rows.push([
          image.s3Url,
          image.imageId,
          image.index,
          name,
          dimensions,
          color,
          link
        ]);
      }

      console.log(`  ✓ Added ${images.length} rows to sheet`);
    } catch (error) {
      console.error(`  ✗ Error processing product:`, error);
    }
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Processed ${rows.length} products successfully`);
  console.log('='.repeat(60));

  // Update Google Sheet
  if (rows.length > 0) {
    await updateGoogleSheet(rows);
  } else {
    console.log('\n⚠ No products to write to sheet');
  }

  console.log('\n✓ All done!');
  console.log(`\nGoogle Sheet: https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}`);
}

main().catch(console.error);
