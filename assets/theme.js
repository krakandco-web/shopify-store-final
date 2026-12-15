(() => {
  // 1. Hero Carousel
  document.querySelectorAll("[data-hero-carousel]").forEach((carousel) => {
    const slides = Array.from(carousel.querySelectorAll(".hero-slide"));
    const dots = Array.from(carousel.querySelectorAll(".hero-slide-controls button"));
    if (slides.length <= 1) return;

    let active = 0;
    let paused = false;
    let timer = null;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const setSlide = (nextIndex) => {
      active = (nextIndex + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        const isCurrent = i === active;
        slide.setAttribute("data-active", isCurrent ? "true" : "false");
        slide.setAttribute("aria-hidden", isCurrent ? "false" : "true");
      });
      dots.forEach((dot, i) => {
        dot.setAttribute("aria-pressed", i === active ? "true" : "false");
      });
    };

    const schedule = () => {
      window.clearTimeout(timer);
      if (paused || reducedMotion.matches) return;
      timer = window.setTimeout(() => {
        setSlide(active + 1);
        schedule();
      }, 6500);
    };

    dots.forEach((dot, index) => {
      dot.addEventListener("click", () => {
        setSlide(index);
        schedule();
      });
    });

    carousel.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse") {
        paused = true;
        window.clearTimeout(timer);
      }
    });
    carousel.addEventListener("pointerleave", () => {
      paused = false;
      schedule();
    });

    schedule();
  });

  // 2. Search Dialog + Shopify Predictive Search
  const searchOpenBtn = document.querySelector("[data-search-open]");
  const searchDialog = document.querySelector("[data-search-dialog]");
  if (searchOpenBtn && searchDialog) {
    const closeBtn = searchDialog.querySelector("[data-search-close]");
    const input = searchDialog.querySelector("input[type='search']");
    const resultsList = searchDialog.querySelector("[data-search-results]");
    const emptyNotice = searchDialog.querySelector("[data-search-empty]");
    const submitBtn = searchDialog.querySelector("button[type='submit']");

    searchOpenBtn.addEventListener("click", () => {
      searchDialog.showModal();
      input?.focus();
    });
    closeBtn?.addEventListener("click", () => searchDialog.close());

    let fetchController = null;
    input?.addEventListener("input", async () => {
      const term = input.value.trim();
      if (submitBtn) submitBtn.disabled = !term;
      if (!term) {
        if (resultsList) resultsList.innerHTML = "";
        if (emptyNotice) emptyNotice.hidden = true;
        return;
      }
      if (fetchController) fetchController.abort();
      fetchController = new AbortController();
      try {
        const res = await fetch(
          `/search/suggest.json?q=${encodeURIComponent(term)}&resources[type]=product&resources[limit]=6`,
          { signal: fetchController.signal },
        );
        if (!res.ok) return;
        const data = await res.json();
        const products = data?.resources?.results?.products ?? [];
        if (resultsList) {
          resultsList.innerHTML = products
            .map(
              (p) =>
                `<li><a href="${p.url}">${p.title.replace(/</g, "&lt;")}</a></li>`,
            )
            .join("");
        }
        if (emptyNotice) emptyNotice.hidden = products.length > 0;
      } catch {
        // Ignore aborted requests
      }
    });
  }

  // 3. Shopify Cart AJAX (+ -> - qty + stepper & header badge sync)
  const updateHeaderBadge = (count) => {
    const badge = document.querySelector(".cart-link span");
    const link = document.querySelector(".cart-link");
    if (badge) badge.textContent = String(count);
    if (link) link.setAttribute("aria-label", `Cart ${count}`);
  };

  const syncCardSteppers = (cart) => {
    const qtyByVariant = {};
    (cart?.items || []).forEach((item) => {
      qtyByVariant[String(item.variant_id)] =
        (qtyByVariant[String(item.variant_id)] || 0) + item.quantity;
    });

    document.querySelectorAll("[data-card-cart]").forEach((wrapper) => {
      const variantId = wrapper.getAttribute("data-variant-id");
      const name = wrapper.getAttribute("data-product-name") || "product";
      const available = wrapper.getAttribute("data-available") !== "false";
      const qty = qtyByVariant[variantId] || 0;

      if (qty > 0) {
        wrapper.innerHTML = `
          <div class="card-stepper" role="group" aria-label="${name} quantity">
            <button type="button" data-qty-delta="-1" aria-label="Remove one ${name}">−</button>
            <span aria-live="polite">${qty}</span>
            <button type="button" data-qty-delta="1" aria-label="Add one more ${name}">+</button>
          </div>
        `;
      } else {
        wrapper.innerHTML = `
          <button
            type="button"
            class="add"
            data-qty-delta="1"
            aria-label="Add ${name} to cart"
            ${available ? "" : "disabled"}
          >+</button>
        `;
      }
    });
  };

  const refreshCart = async () => {
    try {
      const res = await fetch("/cart.js");
      if (!res.ok) return;
      const cart = await res.json();
      updateHeaderBadge(cart.item_count || 0);
      syncCardSteppers(cart);
    } catch {
      // Ignore network errors
    }
  };

  document.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-card-cart] [data-qty-delta]");
    if (!btn) return;
    event.preventDefault();
    const wrapper = btn.closest("[data-card-cart]");
    const variantId = Number(wrapper?.getAttribute("data-variant-id"));
    const delta = Number(btn.getAttribute("data-qty-delta"));
    if (!variantId || !delta) return;

    btn.disabled = true;
    try {
      const cartRes = await fetch("/cart.js");
      const cart = await cartRes.json();
      const existing = (cart.items || []).find((i) => i.variant_id === variantId);
      const currentQty = existing ? existing.quantity : 0;
      const nextQty = Math.max(0, currentQty + delta);

      if (currentQty === 0 && delta > 0) {
        await fetch("/cart/add.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: variantId, quantity: delta }),
        });
      } else {
        await fetch("/cart/change.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: String(variantId), quantity: nextQty }),
        });
      }
      await refreshCart();
    } finally {
      btn.disabled = false;
    }
  });

  if (document.querySelector("[data-card-cart]")) {
    refreshCart();
  }

  // 4. Sample product preview steppers & preview cart (shown only when Shopify has 0 products)
  const sampleKey = "krak-shopify-sample-cart";
  const sampleCatalogue = {
    "original-murukku": {
      name: "Original Murukku",
      size: "200 g",
      price: 249,
      description: "Golden, crisp spirals inspired by a South Indian favourite.",
      thumbType: "img",
    },
    "peri-peri-murukku": {
      name: "Peri Peri Murukku",
      size: "200 g",
      price: 249,
      description: "A fiery peri peri twist on a crisp South Indian classic.",
      pos: "36.54% 47.62%",
    },
    nimki: {
      name: "Nimki",
      size: "200 g",
      price: 199,
      description: "Crisp, savoury triangles inspired by North Indian teatime.",
      pos: "63.56% 47.62%",
    },
    "chocolate-brownie": {
      name: "Chocolate Brownie",
      size: "4 pcs",
      price: 299,
      description: "Rich chocolate brownies with a fudgy centre.",
      pos: "90.89% 47.62%",
    },
  };
  const readSampleCart = () => {
    try {
      return JSON.parse(localStorage.getItem(sampleKey) || "{}") || {};
    } catch {
      return {};
    }
  };
  const renderSampleCartPage = (sampleCart) => {
    const container = document.querySelector("[data-sample-cart-page]");
    if (!container) return;
    const murukkuImg = container.getAttribute("data-murukku-img") || "";
    const refImg = container.getAttribute("data-ref-img") || "";
    const shopUrl = container.getAttribute("data-shop-url") || "/collections/all";

    const entries = Object.entries(sampleCart)
      .filter(([slug, qty]) => sampleCatalogue[slug] && Number(qty) > 0)
      .map(([slug, qty]) => ({ slug, qty: Number(qty), ...sampleCatalogue[slug] }));

    if (!entries.length) {
      container.innerHTML = `
        <div class="empty">
          <p>Your cart is empty.</p>
          <a class="button primary" href="${shopUrl}">Shop Snacks</a>
        </div>
      `;
      return;
    }

    let total = 0;
    const itemsHtml = entries
      .map((item) => {
        const lineTotal = item.price * item.qty;
        total += lineTotal;
        const thumbHtml =
          item.thumbType === "img"
            ? `<img src="${murukkuImg}" alt="${item.name}" class="product-art" width="120" height="120">`
            : `<div role="img" aria-label="${item.name}" class="artwork product-art" style="aspect-ratio: 2.3125; background-image: url('${refImg}'); background-size: 540.09% 1366.67%; background-position: ${item.pos};"></div>`;

        return `
          <li>
            <a href="${shopUrl}" class="cart-thumb" aria-label="${item.name}">
              ${thumbHtml}
            </a>
            <div class="cart-item-info">
              <a href="${shopUrl}"><strong>${item.name}</strong></a>
              <small>${item.size} · ₹${item.price}</small>
            </div>
            <div class="stepper" data-sample-cart="${item.slug}" data-product-name="${item.name}">
              <button type="button" data-sample-delta="-1" aria-label="Decrease ${item.name} quantity">−</button>
              <span>${item.qty}</span>
              <button type="button" data-sample-delta="1" aria-label="Increase ${item.name} quantity">+</button>
            </div>
            <strong class="cart-line-total">₹${lineTotal}</strong>
          </li>
        `;
      })
      .join("");

    container.innerHTML = `
      <ul class="cart-items">${itemsHtml}</ul>
      <div class="cart-summary-card">
        <div class="cart-summary-row">
          <span>Subtotal</span>
          <strong>₹${total}</strong>
        </div>
        <div class="cart-summary-row">
          <span>Shipping &amp; Taxes</span>
          <strong>Calculated at Shopify checkout</strong>
        </div>
        <div class="cart-summary-row cart-total-row">
          <strong>Total</strong>
          <strong>₹${total}</strong>
        </div>
      </div>
      <p><small>Add real products in Shopify Admin to enable live Shopify shipping rates &amp; payment checkout.</small></p>
      <div class="cart-actions">
        <a class="button primary" href="${container.getAttribute("data-checkout-url") || "/checkout"}">Proceed to Checkout</a>
        <a class="button secondary" href="${shopUrl}">Continue Shopping</a>
      </div>
    `;
  };
  const renderSampleSteppers = () => {
    const sampleCart = readSampleCart();
    let totalCount = 0;
    Object.entries(sampleCart).forEach(([slug, qty]) => {
      if (sampleCatalogue[slug] && Number(qty) > 0) totalCount += Number(qty);
    });
    if (!document.querySelector("[data-card-cart]")) {
      updateHeaderBadge(totalCount);
    }

    document.querySelectorAll("[data-sample-cart]").forEach((wrapper) => {
      if (wrapper.closest("[data-sample-cart-page]")) return;
      const slug = wrapper.getAttribute("data-sample-cart");
      const name = wrapper.getAttribute("data-product-name") || "snack";
      const qty = Math.max(0, Number(sampleCart[slug] || 0));
      if (qty > 0) {
        wrapper.innerHTML = `
          <div class="card-stepper" role="group" aria-label="${name} quantity">
            <button type="button" data-sample-delta="-1" aria-label="Remove one ${name}">−</button>
            <span aria-live="polite">${qty}</span>
            <button type="button" data-sample-delta="1" aria-label="Add one more ${name}">+</button>
          </div>
        `;
      } else {
        wrapper.innerHTML = `
          <button type="button" class="add" data-sample-delta="1" aria-label="Add ${name} to cart">+</button>
        `;
      }
    });
    renderSampleCartPage(sampleCart);
  };
  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-sample-cart] [data-sample-delta]");
    if (!btn) return;
    event.preventDefault();
    const wrapper = btn.closest("[data-sample-cart]");
    const slug = wrapper?.getAttribute("data-sample-cart");
    const delta = Number(btn.getAttribute("data-sample-delta"));
    if (!slug || !delta) return;
    const cart = readSampleCart();
    const next = Math.max(0, (cart[slug] || 0) + delta);
    if (next > 0) cart[slug] = next;
    else delete cart[slug];
    localStorage.setItem(sampleKey, JSON.stringify(cart));
    renderSampleSteppers();
  });
  if (
    document.querySelector("[data-sample-cart]") ||
    document.querySelector("[data-sample-cart-page]")
  ) {
    renderSampleSteppers();
  }

  // 5. Shop Page Collection Filters & Live Search (without Sort by)
  const shopBrowse = document.querySelector("[data-shop-browse]");
  if (shopBrowse) {
    const filterButtons = Array.from(shopBrowse.querySelectorAll("[data-shop-filter]"));
    const searchInput = shopBrowse.querySelector("[data-shop-search]");
    const cards = Array.from(shopBrowse.querySelectorAll("[data-shop-card]"));
    const emptyMsg = shopBrowse.querySelector("[data-shop-empty]");
    const params = new URLSearchParams(window.location.search);

    let activeFilter = "all";
    const rangeParam = (params.get("range") || "").toLowerCase();
    if (rangeParam === "sweet" || rangeParam === "brownies" || rangeParam === "brownie") {
      activeFilter = "brownies";
    } else if (rangeParam === "crunchy") {
      activeFilter = "crunchy";
    }
    if (params.get("q") && searchInput) {
      searchInput.value = params.get("q");
    }

    const applyShopFilter = () => {
      const term = (searchInput?.value || "").trim().toLowerCase();
      let visibleCount = 0;
      cards.forEach((card) => {
        const cats = (card.getAttribute("data-collection") || "").toLowerCase();
        const title = (card.getAttribute("data-title") || "").toLowerCase();
        const matchCat =
          activeFilter === "all" ||
          (activeFilter === "crunchy" &&
            (cats.includes("crunchy") ||
              cats.includes("south indian") ||
              cats.includes("north indian") ||
              title.includes("murukku") ||
              title.includes("nimki"))) ||
          (activeFilter === "brownies" &&
            (cats.includes("brownie") ||
              cats.includes("sweet") ||
              title.includes("brownie")));
        const matchQuery = !term || title.includes(term);
        const show = matchCat && matchQuery;
        card.hidden = !show;
        if (show) visibleCount += 1;
      });
      if (emptyMsg) emptyMsg.hidden = visibleCount > 0;
      filterButtons.forEach((btn) => {
        const key = btn.getAttribute("data-shop-filter");
        btn.setAttribute("aria-pressed", key === activeFilter ? "true" : "false");
      });
    };

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.getAttribute("data-shop-filter") || "all";
        applyShopFilter();
      });
    });
    searchInput?.addEventListener("input", applyShopFilter);
    applyShopFilter();
  }

  // 6. Native Shopify Product Detail Page (gallery, variants, quantity, AJAX add)
  const productPage = document.querySelector("[data-product-page]");
  if (productPage) {
    const stageImg = productPage.querySelector("[data-product-stage-img]");
    const thumbs = Array.from(productPage.querySelectorAll("[data-product-thumb]"));
    thumbs.forEach((thumb) => {
      thumb.addEventListener("click", () => {
        const src = thumb.getAttribute("data-src");
        const alt = thumb.getAttribute("data-alt") || "";
        if (stageImg && src) {
          stageImg.src = src;
          stageImg.alt = alt;
        }
        thumbs.forEach((t) =>
          t.setAttribute("aria-pressed", t === thumb ? "true" : "false"),
        );
      });
    });

    const variantSelect = productPage.querySelector("select[data-product-variant]");
    const priceEl = productPage.querySelector("[data-product-price]");
    const compareEl = productPage.querySelector("[data-product-compare-price]");
    const submitBtn = productPage.querySelector("[data-product-submit]");
    const detailCartHost = productPage.querySelector("[data-detail-cart]");
    const statusEl = productPage.querySelector("[data-product-status]");
    const statusText = productPage.querySelector("[data-product-status-text]");
    const productTitle = detailCartHost?.getAttribute("data-product-name") || "Item";

    const getVariantId = () =>
      Number(productPage.querySelector("[data-product-variant]")?.value);

    const renderDetailCart = (cart) => {
      if (!detailCartHost) return;
      const vid = getVariantId();
      const existing = (cart?.items || []).find((i) => i.variant_id === vid);
      const qty = existing ? existing.quantity : 0;
      const available = detailCartHost.getAttribute("data-available") !== "false";

      if (qty > 0) {
        detailCartHost.innerHTML = `
          <div class="stepper">
            <button type="button" data-detail-delta="-1" aria-label="Decrease ${productTitle} quantity">−</button>
            <span aria-live="polite">${qty}</span>
            <button type="button" data-detail-delta="1" aria-label="Increase ${productTitle} quantity">+</button>
          </div>
        `;
        if (statusText) statusText.textContent = `${productTitle}: ${qty} in your cart`;
        if (statusEl) statusEl.hidden = false;
      } else {
        detailCartHost.innerHTML = `
          <button
            type="button"
            class="add"
            data-detail-delta="1"
            aria-label="Add ${productTitle} to cart"
            ${available ? "" : "disabled"}
          >+</button>
        `;
        if (statusEl) statusEl.hidden = true;
      }
    };

    const syncDetailCart = async () => {
      try {
        const res = await fetch("/cart.js");
        if (!res.ok) return;
        const cart = await res.json();
        updateHeaderBadge(cart.item_count || 0);
        syncCardSteppers(cart);
        renderDetailCart(cart);
      } catch {
        // Ignore network errors
      }
    };

    const changeDetailQty = async (delta) => {
      const vid = getVariantId();
      if (!vid || !delta) return;
      const cartRes = await fetch("/cart.js");
      const cart = await cartRes.json();
      const existing = (cart.items || []).find((i) => i.variant_id === vid);
      const currentQty = existing ? existing.quantity : 0;
      const nextQty = Math.max(0, currentQty + delta);

      if (currentQty === 0 && delta > 0) {
        await fetch("/cart/add.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: vid, quantity: delta }),
        });
      } else {
        await fetch("/cart/change.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: String(vid), quantity: nextQty }),
        });
      }
      await syncDetailCart();
    };

    variantSelect?.addEventListener("change", () => {
      const opt = variantSelect.selectedOptions[0];
      if (!opt) return;
      const price = opt.getAttribute("data-price") || "";
      const comparePrice = opt.getAttribute("data-compare-price") || "";
      const available = opt.getAttribute("data-available") !== "false";
      const variantImg = opt.getAttribute("data-img");
      if (stageImg && variantImg) {
        stageImg.src = variantImg;
      }
      if (detailCartHost) {
        detailCartHost.setAttribute("data-variant-id", opt.value);
        detailCartHost.setAttribute("data-available", available ? "true" : "false");
      }
      if (priceEl) {
        priceEl.textContent = price;
      }
      if (compareEl) {
        compareEl.textContent = comparePrice;
        compareEl.hidden = !comparePrice;
      }
      if (submitBtn) {
        submitBtn.disabled = !available;
        submitBtn.textContent = available ? "Add to Cart" : "Sold Out";
      }
      syncDetailCart();
    });

    detailCartHost?.addEventListener("click", async (event) => {
      const btn = event.target.closest("[data-detail-delta]");
      if (!btn) return;
      btn.disabled = true;
      try {
        await changeDetailQty(Number(btn.getAttribute("data-detail-delta")));
      } finally {
        btn.disabled = false;
      }
    });

    const productForm = productPage.querySelector("[data-product-form]");
    productForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submitBtn) submitBtn.disabled = true;
      try {
        await changeDetailQty(1);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    syncDetailCart();
  }

  // 7. Sample Product Detail Fallback Page (when product is not yet in Shopify Admin)
  const sampleDetailHost = document.querySelector('[data-fallback-route="sample-product"]');
  if (sampleDetailHost && !sampleDetailHost.hidden) {
    const slug = window.location.pathname
      .toLowerCase()
      .split("/products/")[1]
      ?.split("/")[0]
      ?.split("?")[0];
    const item = slug ? sampleCatalogue[slug] : null;
    if (item) {
      document.title = `${item.name} | KRAK&CO.`;
      const murukkuImg = sampleDetailHost.getAttribute("data-murukku-img") || "";
      const refImg = sampleDetailHost.getAttribute("data-ref-img") || "";
      const shopUrl = sampleDetailHost.getAttribute("data-shop-url") || "/collections/all";
      const cartUrl = sampleDetailHost.getAttribute("data-cart-url") || "/cart";

      const mediaHtml =
        item.thumbType === "img"
          ? `<img src="${murukkuImg}" alt="${item.name}" class="product-art original-murukku-art" width="1200" height="614">`
          : `<div role="img" aria-label="${item.name}" class="artwork product-art" style="aspect-ratio: 2.3125; background-image: url('${refImg}'); background-size: 540.09% 1366.67%; background-position: ${item.pos};"></div>`;

      sampleDetailHost.innerHTML = `
        <section class="section shell product-detail">
          <div class="product-detail-gallery">
            <div class="product-detail-stage">${mediaHtml}</div>
          </div>
          <div>
            <a href="${shopUrl}">All Snacks</a>
            <h1>${item.name}</h1>
            <p>${item.description}</p>
            <p class="product-price">₹${item.price}</p>
            <p class="quantity-label"><span>Pack size:</span> <span>${item.size}</span></p>
            <div class="quantity-label">
              <span>Quantity</span>
              <div data-sample-detail-control></div>
            </div>
            <button type="button" class="button primary" data-sample-detail-add>Add to Cart</button>
            <p data-sample-detail-status hidden>
              <span data-sample-detail-status-text></span> · <a href="${cartUrl}">View cart</a>
            </p>
          </div>
        </section>
      `;

      const addBtn = sampleDetailHost.querySelector("[data-sample-detail-add]");
      const controlHost = sampleDetailHost.querySelector("[data-sample-detail-control]");
      const statusEl = sampleDetailHost.querySelector("[data-sample-detail-status]");
      const statusText = sampleDetailHost.querySelector("[data-sample-detail-status-text]");

      const renderSampleDetailControl = () => {
        const cart = readSampleCart();
        const qty = Math.max(0, Number(cart[slug] || 0));
        if (controlHost) {
          if (qty > 0) {
            controlHost.innerHTML = `
              <div class="stepper">
                <button type="button" data-sample-detail-delta="-1" aria-label="Decrease ${item.name} quantity">−</button>
                <span aria-live="polite">${qty}</span>
                <button type="button" data-sample-detail-delta="1" aria-label="Increase ${item.name} quantity">+</button>
              </div>
            `;
          } else {
            controlHost.innerHTML = `
              <button type="button" class="add" data-sample-detail-delta="1" aria-label="Add ${item.name} to cart">+</button>
            `;
          }
        }
        if (qty > 0) {
          if (statusText) statusText.textContent = `${item.name}: ${qty} in your cart`;
          if (statusEl) statusEl.hidden = false;
        } else if (statusEl) {
          statusEl.hidden = true;
        }
      };

      const updateSampleDetailQty = (delta) => {
        const cart = readSampleCart();
        const next = Math.max(0, (cart[slug] || 0) + delta);
        if (next > 0) cart[slug] = next;
        else delete cart[slug];
        localStorage.setItem(sampleKey, JSON.stringify(cart));
        renderSampleSteppers();
        renderSampleDetailControl();
      };

      controlHost?.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-sample-detail-delta]");
        if (!btn) return;
        updateSampleDetailQty(Number(btn.getAttribute("data-sample-detail-delta")));
      });
      addBtn?.addEventListener("click", () => updateSampleDetailQty(1));
      renderSampleDetailControl();
    }
  }
  // 8. Shopify Live Shipping Rate Estimator on /cart
  const shipBox = document.querySelector("[data-shipping-estimator]");
  if (shipBox) {
    const calcBtn = shipBox.querySelector("[data-ship-calc]");
    const countryInput = shipBox.querySelector("[data-ship-country]");
    const provinceInput = shipBox.querySelector("[data-ship-province]");
    const zipInput = shipBox.querySelector("[data-ship-zip]");
    const resultEl = shipBox.querySelector("[data-ship-result]");
    const summaryShip = document.querySelector("[data-summary-shipping]");
    const summaryTotal = document.querySelector("[data-summary-total]");
    const basePaise = Number(shipBox.getAttribute("data-cart-total") || 0);

    calcBtn?.addEventListener("click", async () => {
      const country = (countryInput?.value || "India").trim();
      const province = (provinceInput?.value || "").trim();
      const zip = (zipInput?.value || "").trim();
      if (!zip) {
        if (resultEl) {
          resultEl.textContent = "Please enter a PIN / postal code.";
          resultEl.hidden = false;
        }
        return;
      }
      calcBtn.disabled = true;
      try {
        const params = new URLSearchParams({
          "shipping_address[country]": country,
          "shipping_address[province]": province,
          "shipping_address[zip]": zip,
        });
        const res = await fetch(`/cart/shipping_rates.json?${params}`);
        const data = await res.json();
        const rates = data?.shipping_rates || [];
        if (!res.ok || !rates.length) {
          if (resultEl) {
            resultEl.textContent =
              "No shipping rates found for that address. Final rates will be calculated at checkout.";
            resultEl.hidden = false;
          }
          return;
        }
        const first = rates[0];
        const ratePaise = Math.round(Number(first.price) * 100);
        if (resultEl) {
          resultEl.textContent = rates
            .map((r) => `${r.name}: ₹${r.price}`)
            .join(" · ");
          resultEl.hidden = false;
        }
        if (summaryShip) summaryShip.textContent = `${first.name} (₹${first.price})`;
        if (summaryTotal) {
          const totalInr = ((basePaise + ratePaise) / 100).toFixed(
            (basePaise + ratePaise) % 100 === 0 ? 0 : 2,
          );
          summaryTotal.textContent = `₹${totalInr}`;
        }
      } catch {
        if (resultEl) {
          resultEl.textContent = "Could not estimate shipping right now.";
          resultEl.hidden = false;
        }
      } finally {
        calcBtn.disabled = false;
      }
    });
  }
})();
