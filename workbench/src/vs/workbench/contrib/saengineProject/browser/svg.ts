/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

const SVG_NS = 'http://www.w3.org/2000/svg';

type Attributes = { readonly [name: string]: string | number | undefined };

/** Creates an SVG element in `parent`'s document and appends it. */
export function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attributes: Attributes = {}, text?: string): SVGElementTagNameMap[K] {
	const element = parent.ownerDocument.createElementNS(SVG_NS, tag);
	for (const [name, value] of Object.entries(attributes)) {
		if (value !== undefined) {
			element.setAttribute(name, String(value));
		}
	}
	if (text !== undefined) {
		element.textContent = text;
	}
	parent.appendChild(element);
	return element;
}
