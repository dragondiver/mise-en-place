export async function extractFirstImageFromPdf(buffer: ArrayBuffer): Promise<Buffer | null> {
  if (buffer.byteLength === 0) return null;

  try {
    // Use legacy build — no Worker needed for server-side use
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs") as any;
    pdfjsLib.GlobalWorkerOptions.workerSrc = "";

    // Copy: pdfjs detaches the buffer it receives, and the caller still
    // needs its own (it uploads the PDF afterwards).
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
    const pdf = await loadingTask.promise;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const opList = await page.getOperatorList();
      const ops = pdfjsLib.OPS;

      for (let i = 0; i < opList.fnArray.length; i++) {
        if (
          opList.fnArray[i] === ops.paintImageXObject ||
          opList.fnArray[i] === ops.paintJpegXObject
        ) {
          const imageName = opList.argsArray[i][0] as string;
          try {
            const imgData = page.commonObjs.get(imageName) as {
              data: Uint8Array;
              width: number;
              height: number;
            } | null;
            if (imgData?.data && imgData.width > 50 && imgData.height > 50) {
              return Buffer.from(imgData.data);
            }
          } catch {
            try {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const imgData2 = (page as any).objs.get(imageName) as {
                data: Uint8Array;
                width: number;
                height: number;
              } | null;
              if (imgData2?.data && imgData2.width > 50 && imgData2.height > 50) {
                return Buffer.from(imgData2.data);
              }
            } catch {
              continue;
            }
          }
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}
