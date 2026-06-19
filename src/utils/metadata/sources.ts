import { LIQUIDATIONS_SERVER_URL_V2, TOKEN_DIRECTORY_API } from '~/constants'
import type { RawBridgesResponse } from '~/containers/Bridges/api.types'
import type { RawCexsResponse } from '~/containers/Cexs/api.types'
import type { IEquitiesCompanyRoute } from '~/containers/Equities/api.types'
import { fetchEquitiesCompanyRouteMetadata } from '~/containers/Equities/server/metadata'
import type { RawAllLiquidationsResponse } from '~/containers/LiquidationsV2/api.types'
import { fetchEmissionsProtocolsList } from '~/containers/Unlocks/api'
import type { ProtocolEmissionSupplyMetricsMap } from '~/containers/Unlocks/api.types'
import { getErrorMessage } from '~/utils/error'
import type { TokenDirectory } from '~/utils/tokenDirectory'
import type { UnlockHistoricalPriceProtocol } from '~/utils/unlocks/historicalPriceRequests'
import { fetchMetadataJson, getMetadataFetchTimeoutMs } from './http'
import type {
	ICategoriesAndTags,
	IChainMetadata,
	IProtocolMetadata,
	IRWAList,
	IRWAPerpsList,
	ITokenListEntry
} from './types'
import { getMetadataUpstreamBase } from './upstream'

export type RawTokenListItem = ITokenListEntry & { id?: string }

export type CoreMetadataSources = {
	protocols: Record<string, IProtocolMetadata>
	chains: Record<string, IChainMetadata>
	categoriesAndTags: ICategoriesAndTags
	chainCategories: string[]
	cexsResponse: RawCexsResponse
	rwaList: IRWAList
	rwaPerpsList: IRWAPerpsList
	tokenlistArray: RawTokenListItem[]
	tokenDirectory: TokenDirectory
	liquidationsResponse: RawAllLiquidationsResponse
	bridgesResponse: RawBridgesResponse
	emissionsProtocolsList: string[]
	emissionsSupplyMetrics: ProtocolEmissionSupplyMetricsMap
	emissions: UnlockHistoricalPriceProtocol[]
	equitiesCompanyRoutes: IEquitiesCompanyRoute[]
}

// When no API_KEY is configured (keyless local dev for external contributors), pro-gated
// upstreams return 402/404. Allow those optional sources to degrade to an empty payload so the
// metadata cache can still be generated from the public keyless sources. When an API_KEY is set
// (production / team / staging), every source stays strict and a failure aborts the pull.
const ALLOW_PARTIAL_METADATA = !process.env.API_KEY

async function fetchNamedMetadataSource<T>(name: string, promise: Promise<T>): Promise<T> {
	try {
		return await promise
	} catch (error) {
		console.warn(`[dev:prepare] Metadata cache: ${name} failed: ${getErrorMessage(error)}`)
		throw error
	}
}

// Like fetchNamedMetadataSource, but tolerates failures in keyless dev by returning `fallback`
// instead of rejecting the whole Promise.all. Still rethrows when an API_KEY is configured.
async function fetchOptionalMetadataSource<T>(name: string, promise: Promise<T>, fallback: T): Promise<T> {
	try {
		return await promise
	} catch (error) {
		console.warn(`[dev:prepare] Metadata cache: ${name} failed: ${getErrorMessage(error)}`)
		if (ALLOW_PARTIAL_METADATA) {
			console.warn(`[dev:prepare] Metadata cache: using empty fallback for ${name} (no API_KEY)`)
			return fallback
		}
		throw error
	}
}

export async function fetchCoreMetadataSources(): Promise<CoreMetadataSources> {
	const coreApiBase = getMetadataUpstreamBase('core')
	const datasetsBase = getMetadataUpstreamBase('datasets')
	const bridgesBase = getMetadataUpstreamBase('bridges')

	const [
		protocols,
		chains,
		categoriesAndTags,
		chainCategoriesResponse,
		cexsResponse,
		rwaList,
		rwaPerpsList,
		tokenlistArray,
		tokenDirectory,
		liquidationsResponse,
		bridgesResponse,
		emissionsProtocolsList,
		emissionsSupplyMetrics,
		emissions,
		equitiesCompanyRoutes
	] = await Promise.all([
		fetchNamedMetadataSource(
			'protocols API',
			fetchMetadataJson<Record<string, IProtocolMetadata>>(
				`${coreApiBase}/config/smol/appMetadata-protocols.json?zz=16`
			)
		),
		fetchNamedMetadataSource(
			'chains API',
			fetchMetadataJson<Record<string, IChainMetadata>>(`${coreApiBase}/config/smol/appMetadata-chains.json?zz=16`)
		),
		fetchNamedMetadataSource(
			'categories and tags API',
			fetchMetadataJson<ICategoriesAndTags>(`${coreApiBase}/config/smol/appMetadata-categoriesAndTags.json?zz=16`)
		),
		fetchNamedMetadataSource(
			'chain categories API',
			fetchMetadataJson<{ categories: string[] }>(`${coreApiBase}/chains2`)
		),
		fetchOptionalMetadataSource('CEX metadata API', fetchMetadataJson<RawCexsResponse>(`${coreApiBase}/cexs?zz=16`), {
			cexs: [],
			cg_volume_cexs: []
		}),
		fetchOptionalMetadataSource(
			'RWA metadata API',
			fetchMetadataJson<IRWAList>(`${getMetadataUpstreamBase('rwa')}/list?zz=16`),
			{ canonicalMarketIds: [], platforms: [], chains: [], categories: [], assetGroups: [], idMap: {} }
		),
		fetchOptionalMetadataSource(
			'RWA perps metadata API',
			fetchMetadataJson<IRWAPerpsList>(`${getMetadataUpstreamBase('rwa-perps')}/list?zz=16`),
			{ contracts: [], venues: [], categories: [], assetGroups: [], total: 0 }
		),
		fetchOptionalMetadataSource(
			'token list API',
			fetchMetadataJson<RawTokenListItem[]>(`${datasetsBase}/tokenlist/sorted.json?zz=16`),
			[]
		),
		fetchOptionalMetadataSource(
			'token directory API',
			fetchMetadataJson<TokenDirectory>(TOKEN_DIRECTORY_API),
			{} as TokenDirectory
		),
		fetchOptionalMetadataSource(
			'liquidations metadata API',
			fetchMetadataJson<RawAllLiquidationsResponse>(`${LIQUIDATIONS_SERVER_URL_V2}/all?zz=16`),
			{ data: {}, tokens: {}, validThresholds: [], timestamp: 0 }
		),
		fetchOptionalMetadataSource(
			'bridges metadata API',
			fetchMetadataJson<RawBridgesResponse>(`${bridgesBase}/bridges?includeChains=true`),
			{ bridges: [], chains: [] }
		),
		fetchOptionalMetadataSource(
			'emissions protocols API',
			fetchEmissionsProtocolsList({ timeout: getMetadataFetchTimeoutMs() }),
			[]
		),
		fetchOptionalMetadataSource(
			'emissions supply metrics API',
			fetchMetadataJson<ProtocolEmissionSupplyMetricsMap>(`${datasetsBase}/emissionsSupplyMetrics`),
			{}
		),
		fetchOptionalMetadataSource(
			'emissions API',
			fetchMetadataJson<UnlockHistoricalPriceProtocol[]>(`${coreApiBase}/emissions`),
			[]
		),
		fetchOptionalMetadataSource('equities company routes API', fetchEquitiesCompanyRouteMetadata(), [])
	])

	return {
		protocols,
		chains,
		categoriesAndTags,
		chainCategories: chainCategoriesResponse.categories,
		cexsResponse,
		rwaList,
		rwaPerpsList,
		tokenlistArray,
		tokenDirectory,
		liquidationsResponse,
		bridgesResponse,
		emissionsProtocolsList,
		emissionsSupplyMetrics,
		emissions,
		equitiesCompanyRoutes
	}
}
