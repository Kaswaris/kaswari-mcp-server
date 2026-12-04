/**
 * Non-ignorable MCP preamble for kaswari_grow_property_crops/v3.
 * Keep marker string in sync with ag_remote_mcp.rs (PROPERTY_CROPS_MCP_HONESTY_MARKER).
 */
export declare const PROPERTY_CROPS_MCP_HONESTY_MARKER = "KASWARI_PROPERTY_CROPS_MCP_HONESTY_V1";
export declare function isPropertyCropsV3(data: unknown): data is Record<string, unknown>;
export declare function propertyCropsMcpHonestyPreamble(data: Record<string, unknown>): string;
export type McpTextContent = {
    type: "text";
    text: string;
};
export type McpImageContent = {
    type: "image";
    data: string;
    mimeType: string;
};
export type McpContent = McpTextContent | McpImageContent;
/** JSON text (+ optional lifted images from visual_cards) with honesty preamble when v3. */
export declare function propertyCropsToolResult(data: unknown, liftVisuals: (payload: unknown) => {
    content: McpContent[];
}): {
    content: McpContent[];
};
//# sourceMappingURL=property-crops-mcp-honesty.d.ts.map