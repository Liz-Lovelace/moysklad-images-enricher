import dotenv from 'dotenv';
import fetch from 'node-fetch';

dotenv.config();

const TARGET_CATEGORIES = [
  'Столы/МДФ/Andromeda',
  'Столы/МДФ/Pegasus',
  'Столы/МДФ/Монти'
];

export async function moyskladAPI(url) {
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

export async function fetchAllProducts() {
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

export async function fetchAllVariants() {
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

export async function fetchProductsInCategories(categories = TARGET_CATEGORIES) {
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
    if (categories.includes(product.pathName)) {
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

export async function getDownloadableImageLink(href) {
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

export async function getImagesForVariant(variantId) {
  console.log(`  Fetching images for variant ${variantId}...`);

  const imagesUrl = `https://api.moysklad.ru/api/remap/1.2/entity/variant/${variantId}/images?fields=downloadPermanentHref`;
  const imagesData = await moyskladAPI(imagesUrl);

  if (!imagesData.rows || imagesData.rows.length === 0) {
    console.log(`  No images found for variant ${variantId}`);
    return [];
  }

  console.log(`  Found ${imagesData.rows.length} images`);

  // Return full API response for each image, with index added
  return imagesData.rows.map((image, index) => ({
    ...image,
    index
  }));
}

export async function downloadImage(downloadHref) {
  const downloadLink = await getDownloadableImageLink(downloadHref);
  const response = await fetch(downloadLink);
  return Buffer.from(await response.arrayBuffer());
}

export async function replaceImagesForVariant(variantId, images) {
  // Validate input shape
  if (!Array.isArray(images)) {
    throw new Error(`Variant ${variantId}: images must be an array`);
  }

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (typeof img !== 'object' || img === null) {
      throw new Error(`Variant ${variantId}, image ${i}: must be an object`);
    }
    if (typeof img.filename !== 'string' || !img.filename) {
      throw new Error(`Variant ${variantId}, image ${i}: filename must be a non-empty string`);
    }
    if (typeof img.content !== 'string' || !img.content) {
      throw new Error(`Variant ${variantId}, image ${i}: content must be a non-empty string (base64)`);
    }
  }

  const url = `https://api.moysklad.ru/api/remap/1.2/entity/variant/${variantId}/images`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.API_TOKEN}`,
      'Accept': 'application/json;charset=utf-8',
      'Accept-Encoding': 'gzip',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(images)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to replace images for variant ${variantId}: ${response.status} ${response.statusText} - ${errorText}`);
  }

  return await response.json();
}

