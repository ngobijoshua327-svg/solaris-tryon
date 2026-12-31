// netlify/functions/tryon.js
const GENLOOK_ENDPOINT = "https://api.genlook.app/tryon/v1/generations";

exports.handler = async (event) => {
  // Handle CORS preflight
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
      body: "",
    };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  const apiKey = process.env.TRYON_API_KEY || process.env.GENLOOK_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: "Missing TRYON_API_KEY in Netlify environment variables." }),
    };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const { personImage, productImage, productName, description } = body;

    if (!personImage || !productImage) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ error: "Both personImage and productImage are required." }),
      };
    }

    // 1. Start the Genlook try-on generation
    const createRes = await fetch(GENLOOK_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        person: {
          image: personImage.startsWith("http")
            ? { source: { url: personImage } }
            : { source: { base64: personImage } },
        },
        products: [
          {
            name: productName || "Solaris Inferno CS1 Sunglasses — Silver Band",
            description:
              description ||
              "Wraparound sport shield sunglasses featuring a matte black lower frame and nose bridge, a brushed metallic silver upper brow bar, dark smoke tinted angular lenses, and sleek black temples with subtle vented brow cutouts. Designed to sit snugly across the bridge of the nose and wrap closely along the temples for a secure, flush fit just below the eyebrows.",
            image: productImage.startsWith("http")
              ? { source: { url: productImage } }
              : { source: { base64: productImage } },
          },
        ],
      }),
    });

    const created = await createRes.json();

    if (!createRes.ok) {
      return {
        statusCode: createRes.status,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ error: created.error || created.message || "Genlook create request failed", details: created }),
      };
    }

    // If Genlook returned the final image URL immediately
    if (created.result?.url || created.output?.url || created.imageUrl) {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({
          imageUrl: created.result?.url || created.output?.url || created.imageUrl,
          id: created.id,
          status: created.status || "completed",
        }),
      };
    }

    // 2. Otherwise poll GET /tryon/v1/generations/{id} until completed (~16s)
    const genId = created.id;
    let status = created.status;
    let resultData = created;

    for (let attempt = 0; attempt < 12 && status !== "completed" && status !== "failed"; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      const pollRes = await fetch(`${GENLOOK_ENDPOINT}/${genId}`, {
        headers: { "x-api-key": apiKey },
      });
      resultData = await pollRes.json();
      status = resultData.status;
    }

    if (status === "failed") {
      return {
        statusCode: 500,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ error: "Genlook render failed", details: resultData }),
      };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({
        imageUrl: resultData.result?.url || resultData.output?.url || resultData.imageUrl || null,
        id: genId,
        status,
        raw: resultData,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
