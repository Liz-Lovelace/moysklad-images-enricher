import dotenv from 'dotenv';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';

dotenv.config();

const TARGET_CATEGORIES = [
  'Столы/МДФ/Andromeda',
  'Столы/МДФ/Pegasus',
  'Столы/МДФ/Монти'
];

const DATA_FILE = path.join(process.cwd(), 'products.json');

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

async function fetchAllProducts() {
  const limit = 1000;
  let offset = 0;
  const allProducts = [];

  console.log('Fetching all products...\n');

  while (true) {
    const url = `https://api.moysklad.ru/api/remap/1.2/entity/product?limit=${limit}&offset=${offset}`;
    const data = await moyskladAPI(url);
    allProducts.push(...data.rows);

    console.log(`  Fetched ${data.rows.length} products (total: ${allProducts.length})`);

    if (data.rows.length < limit) {
      break;
    }

    offset += limit;
  }

  return allProducts;
}

async function fetchAllVariants() {
  const limit = 1000;
  let offset = 0;
  const allVariants = [];

  console.log('Fetching all variants...\n');

  while (true) {
    const url = `https://api.moysklad.ru/api/remap/1.2/entity/variant?limit=${limit}&offset=${offset}`;
    const data = await moyskladAPI(url);
    allVariants.push(...data.rows);

    console.log(`  Fetched ${data.rows.length} variants (total: ${allVariants.length})`);

    if (data.rows.length < limit) {
      break;
    }

    offset += limit;
  }

  return allVariants;
}

async function fetchFromAPI() {
  // Fetch all products to build a map
  const allProducts = await fetchAllProducts();

  // Build a map of product ID to product data
  const productMap = new Map();
  allProducts.forEach(product => {
    productMap.set(product.id, product);
  });

  // Filter for target categories
  const targetProductIds = new Set();
  allProducts.forEach(product => {
    if (TARGET_CATEGORIES.includes(product.pathName)) {
      targetProductIds.add(product.id);
    }
  });

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Found ${targetProductIds.size} parent products in target categories`);
  console.log('='.repeat(60));

  // Fetch all variants
  const allVariants = await fetchAllVariants();

  // Filter variants that belong to our target products
  const products = [];

  console.log('\nFiltering variants for target products...\n');

  for (const variant of allVariants) {
    if (!variant.product || !variant.product.meta) {
      continue;
    }

    // Extract product ID from the href
    const productHref = variant.product.meta.href;
    const productId = productHref.split('/').pop();

    if (targetProductIds.has(productId)) {
      const parentProduct = productMap.get(productId);

      products.push({
        // Variant-specific data (this is the primary data)
        ...variant,

        // Parent product data
        parentProduct: {
          id: parentProduct.id,
          name: parentProduct.name,
          article: parentProduct.article,
          code: parentProduct.code,
          pathName: parentProduct.pathName,
          description: parentProduct.description,
          productFolder: parentProduct.productFolder,
          archived: parentProduct.archived,
          updated: parentProduct.updated,
          attributes: parentProduct.attributes,
          images: parentProduct.images,
          files: parentProduct.files,
          supplier: parentProduct.supplier,
          buyPrice: parentProduct.buyPrice,
          weight: parentProduct.weight,
          volume: parentProduct.volume,
        }
      });
    }
  }

  return products;
}

async function main() {
  console.log('Fetching products from API...\n');
  const products = await fetchFromAPI();

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Total variants (products): ${products.length}`);
  console.log('='.repeat(60));

  // Save to file
  await fs.writeFile(DATA_FILE, JSON.stringify(products, null, 2), 'utf-8');
  console.log(`\n✓ Saved ${products.length} products to ${DATA_FILE}`);
}

main().catch(console.error);
