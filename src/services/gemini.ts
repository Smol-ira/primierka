import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export async function performVirtualTryOn(userPhotoBase64: string, productImageUrl: string, productName: string, category: string) {
  try {
    // Fetch product image and convert to base64
    const productImgResponse = await fetch(productImageUrl);
    const productBlob = await productImgResponse.blob();
    const productBase64 = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
      reader.readAsDataURL(productBlob);
    });

    const isJewelry = category.toLowerCase().includes('украшен') || category.toLowerCase().includes('jewelry') || category.toLowerCase().includes('бижутер');
    const promptText = isJewelry 
      ? `Это фото покупательницы и фото украшения: "${productName}". Надень это украшение на покупательницу. Оно должно быть надето непосредственно на кожу (на голое тело в области шеи/рук/ушей), без одежды под ним в месте соприкосновения. Создай реалистичное фото.`
      : `Это фото покупательницы и фото товара: "${productName}". Пожалуйста, создай реалистичное изображение этой покупательницы, на которой надет этот товар. Сохрани черты лица и фигуру покупательницы, но замени её текущую одежду на этот товар. Результат должен выглядеть как качественное фото из примерочной.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            inlineData: {
              data: userPhotoBase64.split(',')[1] || userPhotoBase64,
              mimeType: 'image/jpeg',
            },
          },
          {
            inlineData: {
              data: productBase64,
              mimeType: 'image/jpeg',
            },
          },
          {
            text: promptText,
          },
        ],
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    
    throw new Error("Не удалось сгенерировать изображение примерки");
  } catch (error) {
    console.error("Virtual Try-On Error:", error);
    throw error;
  }
}
