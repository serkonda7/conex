/**
 * Three.js scene of a drawn floor plan for the 3D view: the plan's walls,
 * doors, windows, pillars, room dividers, stairs, cable trays, desks, desk groups and rooms at their
 * stored heights, and stand-ins for the racks, devices and outlets at their
 * mounting heights (a rack as tall as its rack type's units, an outlet on a
 * wall face as a wall plate with its jacks).
 *
 * World units are the sheet's centimeters. Sheet x is world x, sheet y
 * (down on screen) is world z, and world y points up, so the plan seen from
 * above with the camera to the south reads like the 2D drawing.
 *
 * Everything of one look is merged into one mesh, so even large plans take
 * few draw calls.
 */

import { DEFAULT_WALL_HEIGHT } from 'shared/src/schemas'
import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DoubleSide,
	EdgesGeometry,
	ExtrudeGeometry,
	Group,
	LineBasicMaterial,
	LineSegments,
	type Material,
	Mesh,
	MeshStandardMaterial,
	type Object3D,
	Plane,
	PlaneGeometry,
	Shape,
	ShapeGeometry,
	SRGBColorSpace,
	type Texture,
	TextureLoader,
	Vector2,
	Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { attachment_file_url } from '../api/attachments'
import type { FloorplanDrawingJson, FloorplanDrawingPlacementJson } from '../api/floorplan_drawings'
import {
	along,
	DESK_GROUP_DESKS,
	deskGroupArms,
	deskGroupCorners,
	deskGroupDesk,
	deskOutline,
	direction,
	distance,
	openingShape,
	type Point,
	partitionOutline,
	pillarOutline,
	polygonCenter,
	spanDoorEnds,
	spanDoorShape,
	stairBlocks,
	type WallMount,
	wallMountAt,
	wallPieces,
} from './drawn_plan_geometry'

/** Sizes the plan does not record, cm. */
const SIZES = {
	/** Thickness of a desk top. */
	deskTop: 3,
	/** How far the screens on a desk group's dividers reach above the desks. */
	screen: 46,
	/** Height of a cable tray's sides: the usual 60 mm. */
	tray: 6,
	/** A rack without a rack type. */
	rack: 200,
	/** Plinth and roof of a rack, besides its units. */
	rackFrame: 13,
	/** How far a rack's marker floats above its top. */
	rackMarker: 15,
} as const

/** How much larger than life an outlet's plate is drawn, so it reads at room scale. */
const OUTLET_SCALE = 1.5

/** An outlet's wall plate and jacks, cm: a flush-mounted 80 mm frame, drawn at `OUTLET_SCALE`. */
const OUTLET = {
	/** Side of the plate with up to two jacks. */
	plate: 8 * OUTLET_SCALE,
	/** How far the plate stands off the wall. */
	depth: 1.2 * OUTLET_SCALE,
	/** Width and height of a jack's opening, and how far it stands off the plate. */
	jackWidth: 1.6 * OUTLET_SCALE,
	jackHeight: 1.4 * OUTLET_SCALE,
	jackDepth: 0.2 * OUTLET_SCALE,
	/** Distance between the jacks' centers. */
	jackPitch: 2.6 * OUTLET_SCALE,
	/** Jacks drawn at most, side by side. */
	maxJacks: 4,
	/** Distance from a wall face (cm) within which an outlet counts as on it. */
	onWall: 1,
	/** How far an outlet's marker floats above its plate. */
	marker: 12,
} as const

/** Height of one rack unit, cm. */
const RACK_UNIT = 4.445

/** Footprint side of a rack stand-in, cm (racks carry no size or rotation on the plan). */
const RACK_SIDE = 60

/** Thickness of a door leaf, a window pane, a desk leg and a divider screen, cm. */
const LEAF = 4
const PANE = 2
const LEG = 5
const SCREEN = 3

/** Faces meeting at more than this angle (degrees) get an edge line. */
const CREASE_ANGLE = 30

/** Height of a rack's cabinet, cm: its rack type's units with plinth and roof. */
function rackHeight(placement: Pick<FloorplanDrawingPlacementJson, 'rack_units'>): number {
	return placement.rack_units === null
		? SIZES.rack
		: placement.rack_units * RACK_UNIT + SIZES.rackFrame
}

/** Outline of a rack's cabinet on the sheet. */
export function rackOutline(placement: Pick<FloorplanDrawingPlacementJson, 'x' | 'y'>): Point[] {
	return square([placement.x, placement.y], RACK_SIDE)
}

/** Height of a rack's roof above the floor, cm. */
export function rackTop(
	placement: Pick<FloorplanDrawingPlacementJson, 'elevation' | 'rack_units'>,
): number {
	return placement.elevation + rackHeight(placement)
}

/** The wall face an outlet `placement` sits on, if it is one and lies on a wall of `walls`. */
export function outletMount(
	placement: FloorplanDrawingPlacementJson,
	walls: FloorplanDrawingJson['walls'],
): WallMount | null {
	return placement.port === null
		? null
		: wallMountAt([placement.x, placement.y], walls, OUTLET.onWall)
}

/** Jacks drawn on an outlet's plate. */
function jackCount(placement: FloorplanDrawingPlacementJson): number {
	return Math.min(OUTLET.maxJacks, Math.max(1, placement.port?.ports.length ?? 1))
}

/** Width of an outlet's plate, cm: wider for more than two jacks. */
function plateWidth(jacks: number): number {
	return Math.max(OUTLET.plate, jacks * OUTLET.jackPitch + OUTLET.plate - 2 * OUTLET.jackPitch)
}

/**
 * Where an object's marker is pinned: a rack's above its top, an outlet's
 * on a wall above its plate, a device's and any other outlet's where mounted.
 */
export function markerAnchor(
	placement: FloorplanDrawingPlacementJson,
	walls: FloorplanDrawingJson['walls'],
): { at: Point; height: number } {
	const at: Point = [placement.x, placement.y]
	if (placement.rack_id !== null) {
		return {
			at,
			height: rackTop(placement) + SIZES.rackMarker,
		}
	}
	const mount = outletMount(placement, walls)
	if (mount) {
		return {
			at: along(mount.at, mount.normal, OUTLET.depth),
			height: placement.elevation + OUTLET.plate / 2 + OUTLET.marker,
		}
	}
	return { at, height: placement.elevation }
}

/** The highest wall of `drawing`, cm; a usual storey without walls. */
export function tallestWall(drawing: Pick<FloorplanDrawingJson, 'walls'>): number {
	return drawing.walls.reduce(
		(highest: number, wall) => Math.max(highest, wall.height),
		drawing.walls.length === 0 ? DEFAULT_WALL_HEIGHT : 0,
	)
}

/** Colors of the scene, read from the theme. */
export interface SceneColors {
	background: string
	floor: string
	wall: string
	door: string
	glass: string
	partition: string
	room: string
	stair: string
	tray: string
	desk: string
	deskLinked: string
	rack: string
	pole: string
	/** An outlet's wall plate and its jacks. */
	plate: string
	jack: string
	edge: string
}

/** What the 3D view adds to its scene and disposes again. */
export interface PlanScene {
	root: Group
	/** The walls and doors: what hides markers and labels behind it. */
	occluders: Object3D[]
	/**
	 * Shows the reference image at `opacity` (0..1), loading it on first use;
	 * `null` hides it. The caller renders afterwards.
	 */
	setReferenceOpacity: (opacity: number | null) => void
	/** Releases the scene's geometries, materials and textures. */
	dispose: () => void
}

/** Point `p` of the sheet at height `y`, in world coordinates. */
export function worldPoint(p: Point, y: number): Vector3 {
	return new Vector3(p[0], y, p[1])
}

/** Corners of a strip `width` wide along `a`–`b`, from `from` to `to` cm along it. */
function strip(a: Point, b: Point, width: number, from: number, to: number): Point[] {
	const u = direction(a, b)
	const n: Point = [u[1], -u[0]]
	const half = width / 2
	const p0 = along(a, u, from)
	const p1 = along(a, u, to)
	return [along(p0, n, half), along(p1, n, half), along(p1, n, -half), along(p0, n, -half)]
}

/** Square of side `side` centered on `p`, axis aligned. */
function square(p: Point, side: number): Point[] {
	const h = side / 2
	return [
		[p[0] - h, p[1] - h],
		[p[0] + h, p[1] - h],
		[p[0] + h, p[1] + h],
		[p[0] - h, p[1] + h],
	]
}

/** `p` moved `by` cm toward `to` (not past it). */
function toward(p: Point, to: Point, by: number): Point {
	return along(p, direction(p, to), Math.min(by, distance(p, to)))
}

/** Polygon `points` of the sheet raised from `bottom` to `top` cm. */
function prism(points: Point[], bottom: number, top: number): BufferGeometry | null {
	if (points.length < 3 || top <= bottom) {
		return null
	}
	const shape = new Shape(points.map((p: Point) => new Vector2(p[0], p[1])))
	const geometry = new ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false })
	// The shape lies in x/y and extrudes along +z: turn it to x/z, extruded down, then lift it.
	geometry.rotateX(Math.PI / 2)
	geometry.translate(0, top, 0)
	return geometry
}

/** Flat polygon on the floor at height `y`, facing up. */
function flat(points: Point[], y: number): BufferGeometry | null {
	if (points.length < 3) {
		return null
	}
	const geometry = new ShapeGeometry(new Shape(points.map((p) => new Vector2(p[0], p[1]))))
	geometry.rotateX(Math.PI / 2)
	geometry.translate(0, y, 0)
	return geometry
}

/** Collects geometries per look and merges each look into one mesh. */
class Batch {
	private readonly parts = new Map<Material, BufferGeometry[]>()

	add(material: Material, geometry: BufferGeometry | null): void {
		if (!geometry) {
			return
		}
		const list = this.parts.get(material) ?? []
		// Merging needs the same attributes everywhere: drop the index and the uvs.
		const plain = geometry.index ? geometry.toNonIndexed() : geometry
		if (plain !== geometry) {
			geometry.dispose()
		}
		plain.deleteAttribute('uv')
		list.push(plain)
		this.parts.set(material, list)
	}

	/** One mesh per material, with `edges` drawn along the creases of the solid ones. */
	meshes(edges: Map<Material, LineBasicMaterial>): Object3D[] {
		const out: Object3D[] = []
		for (const [material, list] of this.parts) {
			const merged = mergeGeometries(list)
			for (const part of list) {
				part.dispose()
			}
			if (!merged) {
				continue
			}
			const mesh = new Mesh(merged, material)
			out.push(mesh)
			const edge = edges.get(material)
			if (edge) {
				out.push(new LineSegments(new EdgesGeometry(merged, CREASE_ANGLE), edge))
			}
		}
		return out
	}
}

/** Lines of the outlines `rings` at height `y`, as line segments. */
function outlineSegments(rings: Point[][], y: number): BufferGeometry {
	const positions: number[] = []
	for (const ring of rings) {
		ring.forEach((p: Point, i: number) => {
			const q = ring[(i + 1) % ring.length] as Point
			positions.push(p[0], y, p[1], q[0], y, q[1])
		})
	}
	const geometry = new BufferGeometry()
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
	return geometry
}

/** The reference image on the floor, clipped to the sheet; `on_load` runs once it arrived. */
function referenceImage(
	drawing: FloorplanDrawingJson,
	ref: NonNullable<FloorplanDrawingJson['reference']>,
	on_load: () => void,
): Mesh<PlaneGeometry, MeshStandardMaterial> {
	const height = (ref.width * ref.attachment.height_px) / ref.attachment.width_px
	const texture = new TextureLoader().load(attachment_file_url(ref.attachment), () => on_load())
	texture.colorSpace = SRGBColorSpace
	const material = new MeshStandardMaterial({
		map: texture,
		transparent: true,
		depthWrite: false,
		roughness: 1,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -1,
		// Clipped to the sheet: a moved or scaled image may stick out of it.
		clippingPlanes: [
			new Plane(new Vector3(1, 0, 0), 0),
			new Plane(new Vector3(-1, 0, 0), drawing.width),
			new Plane(new Vector3(0, 0, 1), 0),
			new Plane(new Vector3(0, 0, -1), drawing.height),
		],
	})
	const image = new Mesh(new PlaneGeometry(ref.width, height), material)
	image.rotateX(-Math.PI / 2)
	image.position.set(ref.x + ref.width / 2, 0.5, ref.y + height / 2)
	image.renderOrder = 1
	return image
}

/**
 * Builds the scene of `drawing`, without the reference image until
 * `setReferenceOpacity` shows it; `on_load` runs once its texture arrived, so
 * the view renders again.
 */
export function buildPlanScene(
	drawing: FloorplanDrawingJson,
	colors: SceneColors,
	on_load: () => void,
): PlanScene {
	const root = new Group()
	const materials: Material[] = []
	const textures: Texture[] = []
	const solid = (
		color: string,
		extra: Partial<MeshStandardMaterial> = {},
	): MeshStandardMaterial => {
		const material = new MeshStandardMaterial({ color: new Color(color), roughness: 0.9 })
		Object.assign(material, extra)
		materials.push(material)
		return material
	}
	const see = (color: string, opacity: number): MeshStandardMaterial =>
		solid(color, { transparent: true, opacity, depthWrite: false, side: DoubleSide })
	const line = (color: string, opacity = 1): LineBasicMaterial => {
		const material = new LineBasicMaterial({
			color: new Color(color),
			transparent: opacity < 1,
			opacity,
		})
		materials.push(material)
		return material
	}

	const wall = solid(colors.wall)
	const door = solid(colors.door)
	const glass = see(colors.glass, 0.35)
	const partition = solid(colors.partition)
	const stair = solid(colors.stair)
	const tray = see(colors.tray, 0.6)
	const desk = solid(colors.desk)
	const deskLinked = solid(colors.deskLinked)
	const screen = solid(colors.door)
	const rack = solid(colors.rack)
	const pole = solid(colors.pole)
	const plate = solid(colors.plate)
	const jack = solid(colors.jack)
	const edges = new Map<Material, LineBasicMaterial>([
		[partition, line(colors.edge, 0.6)],
		[stair, line(colors.edge, 0.6)],
		[desk, line(colors.edge, 0.6)],
		[deskLinked, line(colors.edge, 0.6)],
		[rack, line(colors.edge, 0.8)],
		[plate, line(colors.edge, 0.8)],
	])
	const batch = new Batch()

	// The floor: the sheet, then the reference image and the rooms just above it.
	const floor = new Mesh(new PlaneGeometry(drawing.width, drawing.height), solid(colors.floor))
	floor.rotateX(-Math.PI / 2)
	floor.position.set(drawing.width / 2, 0, drawing.height / 2)
	root.add(floor)

	let image: Mesh<PlaneGeometry, MeshStandardMaterial> | undefined
	const setReferenceOpacity = (opacity: number | null): void => {
		if (!image && opacity !== null && drawing.reference) {
			image = referenceImage(drawing, drawing.reference, on_load)
			materials.push(image.material)
			textures.push(image.material.map as Texture)
			root.add(image)
		}
		if (image) {
			image.visible = opacity !== null
			image.material.opacity = opacity ?? 0
		}
	}

	if (drawing.rooms.length > 0) {
		const roomFill = see(colors.room, 0.1)
		roomFill.polygonOffset = true
		roomFill.polygonOffsetFactor = -2
		roomFill.polygonOffsetUnits = -2
		const rooms = new Batch()
		for (const room of drawing.rooms) {
			rooms.add(roomFill, flat(room.points as Point[], 1))
		}
		for (const mesh of rooms.meshes(new Map())) {
			mesh.renderOrder = 2
			root.add(mesh)
		}
		const outline = new LineSegments(
			outlineSegments(
				drawing.rooms.map((room) => room.points as Point[]),
				1.5,
			),
			line(colors.room, 0.5),
		)
		root.add(outline)
	}

	// Walls between their openings; above each opening the wall closes again, below it the sill.
	drawing.walls.forEach((item, index: number) => {
		const openings = drawing.openings.filter((opening) => opening.wall === index)
		for (const piece of wallPieces(item, openings)) {
			batch.add(wall, prism(piece, 0, item.height))
		}
		for (const opening of openings) {
			const shape = openingShape(item, opening)
			// Kept within the wall, which may be lower than the opening reaches.
			const bottom = Math.min(opening.sill, item.height)
			const top = Math.min(opening.sill + opening.height, item.height)
			batch.add(wall, prism(shape.gap, 0, bottom))
			batch.add(wall, prism(shape.gap, top, item.height))
			if (shape.glass) {
				const [a, b] = shape.glass
				batch.add(glass, prism(strip(a, b, PANE, 0, distance(a, b)), bottom, top))
			}
			if (shape.leaf) {
				const [a, b] = shape.leaf
				batch.add(door, prism(strip(a, b, LEAF, 0, distance(a, b)), bottom, top - 1))
			}
			if (shape.panel) {
				batch.add(door, prism(shape.panel, bottom, top - 1))
			}
		}
	})

	// Sliding doors between walls: the half-open panel.
	for (const item of drawing.span_doors) {
		const ends = spanDoorEnds(drawing.walls, item)
		const panel = ends
			? spanDoorShape({ a: ends[0], b: ends[1], hinge: item.hinge, side: item.side }).panel
			: null
		if (panel) {
			batch.add(door, prism(panel, 0, item.height - 1))
		}
	}

	// Pillars from the floor up; room dividers like low walls.
	for (const pillar of drawing.pillars) {
		batch.add(wall, prism(pillarOutline(pillar), 0, pillar.height))
	}
	for (const item of drawing.partitions) {
		batch.add(partition, prism(partitionOutline(item), 0, item.height))
	}

	// Stairs: one block per tread and landing, each a riser higher than the one before.
	for (const flight of drawing.stairs) {
		const { blocks, risers } = stairBlocks(flight)
		for (const block of blocks) {
			batch.add(stair, prism(block.points, 0, (flight.rise / risers) * block.level))
		}
	}

	// Cable trays: runs reaching half their width past their ends, like on the plan.
	for (const run of drawing.trays) {
		const length = distance(run.a, run.b)
		batch.add(
			tray,
			prism(
				strip(run.a, run.b, run.width, -run.width / 2, length + run.width / 2),
				run.elevation,
				run.elevation + SIZES.tray,
			),
		)
	}

	/** A desk top on `outline`, `top` cm high, with legs inset from `corners`. */
	const deskWithLegs = (
		outline: Point[],
		corners: Point[],
		top: number,
		linked: boolean,
	): void => {
		const under = Math.max(0, top - SIZES.deskTop)
		batch.add(linked ? deskLinked : desk, prism(outline, under, top))
		const center = polygonCenter(outline)
		for (const corner of corners) {
			batch.add(pole, prism(square(toward(corner, center, LEG), LEG), 0, under))
		}
	}
	for (const item of drawing.desks) {
		const outline = deskOutline(item)
		deskWithLegs(outline, outline, item.height, item.location_id !== undefined)
	}
	for (const group of drawing.desk_groups) {
		for (const index of DESK_GROUP_DESKS) {
			deskWithLegs(
				deskGroupDesk(group, index),
				[],
				group.height,
				(group.location_ids[index] ?? null) !== null,
			)
		}
		// Legs under the center and the corners; screens on the dividers.
		for (const corner of deskGroupCorners(group)) {
			batch.add(
				pole,
				prism(
					square(toward(corner, group.center, LEG), LEG),
					0,
					Math.max(0, group.height - SIZES.deskTop),
				),
			)
		}
		for (const end of deskGroupArms(group)) {
			batch.add(
				screen,
				prism(
					strip(group.center, end, SCREEN, 0, distance(group.center, end)),
					group.height,
					group.height + SIZES.screen,
				),
			)
		}
	}

	/** A box standing `from`–`to` cm off the wall at `mount`, `width` wide around `center` cm along it. */
	const offWall = (
		mount: WallMount,
		center: number,
		width: number,
		from: number,
		to: number,
	): Point[] => {
		const mid = along(mount.at, mount.along, center)
		const a = along(mid, mount.along, -width / 2)
		const b = along(mid, mount.along, width / 2)
		return [
			along(a, mount.normal, from),
			along(b, mount.normal, from),
			along(b, mount.normal, to),
			along(a, mount.normal, to),
		]
	}

	// Stand-ins of the markers: a rack's cabinet, an outlet's wall plate, a
	// pole under a device's or free outlet's marker.
	for (const placement of drawing.placements) {
		const at: Point = [placement.x, placement.y]
		const base = placement.elevation
		const mount = outletMount(placement, drawing.walls)
		if (placement.rack_id !== null) {
			batch.add(rack, prism(rackOutline(placement), base, rackTop(placement)))
		} else if (mount) {
			const jacks = jackCount(placement)
			const half = OUTLET.plate / 2
			batch.add(
				plate,
				prism(
					offWall(mount, 0, plateWidth(jacks), 0, OUTLET.depth),
					base - half,
					base + half,
				),
			)
			for (let i = 0; i < jacks; i++) {
				batch.add(
					jack,
					prism(
						offWall(
							mount,
							(i - (jacks - 1) / 2) * OUTLET.jackPitch,
							OUTLET.jackWidth,
							OUTLET.depth,
							OUTLET.depth + OUTLET.jackDepth,
						),
						base - OUTLET.jackHeight / 2,
						base + OUTLET.jackHeight / 2,
					),
				)
			}
		} else {
			batch.add(pole, prism(square(at, 2), 0, base - 10))
		}
	}

	const occluders: Object3D[] = []
	for (const mesh of batch.meshes(edges)) {
		root.add(mesh)
		if (mesh instanceof Mesh && (mesh.material === wall || mesh.material === door)) {
			occluders.push(mesh)
		}
	}

	return {
		root,
		occluders,
		setReferenceOpacity,
		dispose: () => {
			root.traverse((object: Object3D) => {
				if (object instanceof Mesh || object instanceof LineSegments) {
					;(object.geometry as BufferGeometry).dispose()
				}
			})
			for (const material of materials) {
				material.dispose()
			}
			for (const texture of textures) {
				texture.dispose()
			}
		},
	}
}
