# Moysklad Product Export

This project fetches product variants from the Moysklad API and saves them to a JSON file for further processing.

## Files

- **`.env`** - Contains the API token (`API_TOKEN`)
- **`products.json`** - The source of truth containing 44 product variants (488KB)
- **`fetch_and_save.js`** - Run this to fetch fresh data from the API and save to `products.json`
- **`fetch_categories.js`** - Main script that loads data from `products.json` by default
- **`package.json`** - Node.js dependencies

## Target Categories

The scripts fetch products from these three categories:
- Столы/МДФ/Andromeda (8 variants)
- Столы/МДФ/Pegasus (25 variants)
- Столы/МДФ/Монти (11 variants)

**Total: 44 product variants**

## Data Structure

Each product in `products.json` is a variant that contains:

### Variant Properties
- `id`, `name`, `code`, `externalCode`
- `characteristics` - Array of variant attributes (Размер, цвет ножек, цвет столешки, etc.)
- `salePrices` - Array of 6 price types (values in kopecks, divide by 100 for rubles)
- `barcodes` - EAN13 codes
- `images` - Link to variant images
- `updated` - Last update timestamp

### Parent Product Properties
Accessible via `parentProduct` object:
- `id`, `name`, `article`, `code`, `pathName`
- `description` - Product description
- `attributes` - Parent attributes (Высота, Ширина, Глубина)
- `buyPrice` - Purchase price
- `supplier` - Supplier information
- `weight`, `volume`

## Usage

### Fetch fresh data from API
```bash
node fetch_and_save.js
```

### Load and work with existing data
```bash
node fetch_categories.js
```

## Notes

- When we say "product", we mean a **variant** (not the parent product)
- The `products.json` file is the source of truth - edit your scripts to load from this file
- All fetching code is preserved in case you need to refresh the data
